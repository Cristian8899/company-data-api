import axios from 'axios'
import pLimit from 'p-limit'
import * as cheerio from 'cheerio'
import {
  normalizeUrl,
  extractDomain
} from './normalization-lib.js'
import { extractCompanyDataFromHtml } from './extraction-lib.js'

const COMMON_PATHS = [
  '',
  '/contact',
  '/contact-us',
  '/about',
  '/about-us',
  '/locations',
  '/location',
  '/find-us',
  '/team',
  '/our-team',
  '/company',
  '/impressum',
  '/legal',
  '/support'
]

const PRIORITY_KEYWORDS = [
  'contact',
  'about',
  'location',
  'locations',
  'find-us',
  'team',
  'company',
  'impressum',
  'legal',
  'support',
  'office',
  'offices',
  'store',
  'stores'
]

const HIGH_PRIORITY_PATH_KEYWORDS = [
  'contact',
  'contact-us',
  'location',
  'locations',
  'find-us',
  'impressum'
]

const MAX_PAGES_PER_SITE = Number(process.env.MAX_PAGES_PER_SITE || 8)
const MAX_DISCOVERED_LINKS = Number(process.env.MAX_DISCOVERED_LINKS || 15)
const MAX_FETCH_RETRIES = Number(process.env.MAX_FETCH_RETRIES || 1)
const FETCH_RETRY_DELAY_MS = Number(process.env.FETCH_RETRY_DELAY_MS || 500)
const HTTP_TIMEOUT_MS = Number(process.env.HTTP_TIMEOUT_MS || 8000)
const MAX_REDIRECTS = Number(process.env.MAX_REDIRECTS || 5)
const MAX_TIME_PER_SITE_MS = Number(process.env.MAX_TIME_PER_SITE_MS || 5000)
const MIN_REQUEST_DELAY_PER_DOMAIN_MS = Number(process.env.MIN_REQUEST_DELAY_PER_DOMAIN_MS || 300)

const domainLastRequestAt = new Map()

const uniqueArray = (values = []) => {
  return [...new Set(values.filter(Boolean))]
}

const mergeSocialLinks = (target = {}, source = {}) => {
  for (const [platform, url] of Object.entries(source)) {
    if (!target[platform] && url) {
      target[platform] = url
    }
  }

  return target
}

const sleep = async (ms = 0) => {
  return await new Promise((resolve) => setTimeout(resolve, ms))
}

const getElapsedTimeMs = (startedAt = 0) => {
  if (!startedAt) return 0
  return Date.now() - startedAt
}

const hasExceededTimeBudget = (startedAt = 0) => {
  if (!startedAt) return false
  return getElapsedTimeMs(startedAt) >= MAX_TIME_PER_SITE_MS
}

const applyDomainRateLimit = async (url = '') => {
  const domain = extractDomain(url)

  if (!domain || MIN_REQUEST_DELAY_PER_DOMAIN_MS <= 0) {
    return
  }

  const now = Date.now()
  const lastRequestAt = domainLastRequestAt.get(domain) || 0
  const elapsedMs = now - lastRequestAt

  if (elapsedMs < MIN_REQUEST_DELAY_PER_DOMAIN_MS) {
    await sleep(MIN_REQUEST_DELAY_PER_DOMAIN_MS - elapsedMs)
  }

  domainLastRequestAt.set(domain, Date.now())
}

const classifyFetchError = (error = {}) => {
  if (error?.response?.status) {
    const status = error.response.status

    if (status === 429) return 'rate_limited'
    if (status === 403) return 'forbidden'
    if (status === 404) return 'not_found'
    if (status >= 400 && status < 500) return 'http_4xx'
    if (status >= 500) return 'http_5xx'
  }

  if (error?.code === 'ECONNABORTED') {
    return 'timeout'
  }

  if (
    error?.code === 'ENOTFOUND' ||
    error?.code === 'EAI_AGAIN'
  ) {
    return 'dns_error'
  }

  if (
    error?.code === 'ECONNREFUSED' ||
    error?.code === 'ECONNRESET' ||
    error?.code === 'ETIMEDOUT'
  ) {
    return 'connection_error'
  }

  return 'request_failed'
}

const shouldRetryFetch = (fetchResult = {}) => {
  if (fetchResult.success) {
    return false
  }

  return [
    'timeout',
    'rate_limited',
    'http_5xx',
    'connection_error',
    'request_failed'
  ].includes(fetchResult.errorType)
}

const buildEmptyCrawlResult = (website, normalizedWebsite = null, domain = null) => {
  return {
    website,
    normalizedWebsite,
    domain,
    crawled: false,
    pagesVisited: [],
    phones: [],
    socialLinks: {},
    addresses: [],
    emails: [],
    companyNames: [],
    signalSources: {
      phones: [],
      socialLinks: {},
      addresses: [],
      emails: [],
      companyNames: []
    },
    crawlMetadata: {
      totalFetchAttempts: 0,
      successfulFetches: 0,
      failedFetches: 0,
      retriedFetches: 0,
      failureReasons: {},
      pageFetches: [],
      crawlDurationMs: 0,
      stoppedEarly: false,
      stopReason: null,
      timeBudgetExceeded: false
    }
  }
}

const buildCandidateBaseUrls = (website) => {
  const domain = extractDomain(website)

  if (!domain) {
    return []
  }

  return uniqueArray([
    `https://${domain}`,
    `https://www.${domain}`,
    `http://${domain}`,
    `http://www.${domain}`
  ])
}

const buildSuccessfulFetchResult = (response = {}, fallbackUrl = '') => {
  const finalUrl = response?.request?.res?.responseUrl || fallbackUrl
  const contentType = response?.headers?.['content-type'] || null

  if (typeof response?.data !== 'string') {
    return {
      success: false,
      html: null,
      finalUrl,
      status: response?.status || null,
      contentType,
      errorType: 'non_html_response',
      attemptCount: 1
    }
  }

  return {
    success: true,
    html: response.data,
    finalUrl,
    status: response?.status || null,
    contentType,
    attemptCount: 1
  }
}

const isSkippableResourceUrl = (url = '') => {
  return /\.(pdf|jpg|jpeg|png|gif|webp|svg|zip|rar|doc|docx|xls|xlsx|ppt|pptx)$/i.test(url)
}

const fetchPage = async (url) => {
  let attempt = 0
  let lastFailureResult = null

  while (attempt <= MAX_FETCH_RETRIES) {
    try {
      await applyDomainRateLimit(url)

      const response = await axios.get(url, {
        timeout: HTTP_TIMEOUT_MS,
        maxRedirects: MAX_REDIRECTS,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; CompanyDataBot/1.0; +https://example.com/bot)'
        },
        validateStatus: (status) => status >= 200 && status < 400
      })

      const successResult = buildSuccessfulFetchResult(response, url)
      successResult.attemptCount = attempt + 1
      return successResult
    } catch (error) {
      lastFailureResult = {
        success: false,
        html: null,
        finalUrl: url,
        status: error?.response?.status || null,
        contentType: error?.response?.headers?.['content-type'] || null,
        errorType: classifyFetchError(error),
        attemptCount: attempt + 1
      }

      if (attempt < MAX_FETCH_RETRIES && shouldRetryFetch(lastFailureResult)) {
        const delayMs = FETCH_RETRY_DELAY_MS * (2 ** attempt)
        await sleep(delayMs)
        attempt += 1
        continue
      }

      return lastFailureResult
    }
  }

  return lastFailureResult || {
    success: false,
    html: null,
    finalUrl: url,
    status: null,
    contentType: null,
    errorType: 'request_failed',
    attemptCount: attempt + 1
  }
}

const scoreDiscoveredPath = (path = '') => {
  if (!path) return 0

  const normalizedPath = path.toLowerCase()
  let score = 0

  for (const keyword of PRIORITY_KEYWORDS) {
    if (normalizedPath.includes(keyword)) {
      score += 10
    }
  }

  for (const keyword of HIGH_PRIORITY_PATH_KEYWORDS) {
    if (normalizedPath.includes(keyword)) {
      score += 8
    }
  }

  const slashCount = (normalizedPath.match(/\//g) || []).length

  if (slashCount <= 1) {
    score += 5
  } else if (slashCount >= 3) {
    score -= 5
  }

  if (
    normalizedPath.includes('/blog') ||
    normalizedPath.includes('/news') ||
    normalizedPath.includes('/post') ||
    normalizedPath.includes('/category') ||
    normalizedPath.includes('/tag') ||
    normalizedPath.includes('/product') ||
    normalizedPath.includes('/shop') ||
    normalizedPath.includes('/cart')
  ) {
    score -= 20
  }

  return score
}

const extractPriorityPathsFromHtml = (html = '', baseUrl = '') => {
  if (!html || typeof html !== 'string' || !baseUrl) {
    return []
  }

  const $ = cheerio.load(html)
  const pathScores = new Map()

  $('a[href]').each((_, element) => {
    const rawHref = ($(element).attr('href') || '').trim()

    if (!rawHref) return
    if (rawHref.startsWith('#')) return
    if (rawHref.startsWith('mailto:')) return
    if (rawHref.startsWith('tel:')) return
    if (rawHref.startsWith('javascript:')) return

    try {
      const absoluteUrl = new URL(rawHref, baseUrl)
      const base = new URL(baseUrl)

      const normalizedHostname = absoluteUrl.hostname.replace(/^www\./i, '').toLowerCase()
      const normalizedBaseHostname = base.hostname.replace(/^www\./i, '').toLowerCase()

      if (normalizedHostname !== normalizedBaseHostname) {
        return
      }

      if (isSkippableResourceUrl(absoluteUrl.pathname)) {
        return
      }

      const normalizedPath = absoluteUrl.pathname.replace(/\/+$/, '') || '/'
      const linkText = $(element).text().replace(/\s+/g, ' ').trim().toLowerCase()
      const hrefText = rawHref.toLowerCase()
      const pathText = normalizedPath.toLowerCase()

      const isPriorityPath = PRIORITY_KEYWORDS.some((keyword) => {
        return (
          linkText.includes(keyword) ||
          hrefText.includes(keyword) ||
          pathText.includes(keyword)
        )
      })

      if (!isPriorityPath) {
        return
      }

      if (normalizedPath === '/') {
        pathScores.set('', Math.max(pathScores.get('') || 0, 100))
        return
      }

      const score =
        scoreDiscoveredPath(normalizedPath) +
        (linkText ? 3 : 0) +
        (hrefText.includes('?') ? -3 : 0)

      const previousScore = pathScores.get(normalizedPath) || 0
      pathScores.set(normalizedPath, Math.max(previousScore, score))
    } catch (_error) {
      // ignore invalid hrefs
    }
  })

  return [...pathScores.entries()]
    .sort((left, right) => right[1] - left[1])
    .slice(0, MAX_DISCOVERED_LINKS)
    .map(([path]) => path)
}

const getPagePriorityScore = (pageUrl = '') => {
  if (!pageUrl) return 0

  const normalizedUrl = pageUrl.toLowerCase()
  let score = 0

  for (const keyword of PRIORITY_KEYWORDS) {
    if (normalizedUrl.includes(keyword)) {
      score += 10
    }
  }

  for (const keyword of HIGH_PRIORITY_PATH_KEYWORDS) {
    if (normalizedUrl.includes(keyword)) {
      score += 8
    }
  }

  return score
}

const hasEnoughSignals = (aggregateResult = {}, currentPageUrl = '') => {
  const phonesCount = (aggregateResult.phones || []).length
  const socialCount = Object.keys(aggregateResult.socialLinks || {}).length
  const addressCount = (aggregateResult.addresses || []).length
  const emailCount = (aggregateResult.emails || []).length
  const companyNameCount = (aggregateResult.companyNames || []).length
  const pagePriorityScore = getPagePriorityScore(currentPageUrl)

  if (pagePriorityScore >= 18) {
    if (phonesCount > 0 && socialCount > 0) {
      return true
    }

    if (phonesCount > 0 && addressCount > 0) {
      return true
    }

    if (phonesCount > 0 && emailCount > 0) {
      return true
    }

    if (addressCount > 0 && emailCount > 0) {
      return true
    }
  }

  if (phonesCount > 0 && socialCount > 0 && companyNameCount > 0) {
    return true
  }

  if (phonesCount > 0 && addressCount > 0 && companyNameCount > 0) {
    return true
  }

  if (phonesCount > 0 && emailCount > 0 && companyNameCount > 0) {
    return true
  }

  if (socialCount >= 2 && companyNameCount > 0) {
    return true
  }

  return false
}

const registerFetchResult = (aggregateResult = {}, pageUrl = '', fetchResult = {}) => {
  if (!aggregateResult.crawlMetadata) {
    aggregateResult.crawlMetadata = {
      totalFetchAttempts: 0,
      successfulFetches: 0,
      failedFetches: 0,
      retriedFetches: 0,
      failureReasons: {},
      pageFetches: [],
      crawlDurationMs: 0,
      stoppedEarly: false,
      stopReason: null,
      timeBudgetExceeded: false
    }
  }

  const metadata = aggregateResult.crawlMetadata

  metadata.totalFetchAttempts += Number(fetchResult.attemptCount || 0)

  if ((fetchResult.attemptCount || 0) > 1) {
    metadata.retriedFetches += 1
  }

  if (fetchResult.success) {
    metadata.successfulFetches += 1
  } else {
    metadata.failedFetches += 1
    const errorType = fetchResult.errorType || 'unknown_error'
    metadata.failureReasons[errorType] = (metadata.failureReasons[errorType] || 0) + 1
  }

  metadata.pageFetches.push({
    pageUrl,
    success: Boolean(fetchResult.success),
    status: fetchResult.status || null,
    errorType: fetchResult.errorType || null,
    finalUrl: fetchResult.finalUrl || pageUrl,
    attemptCount: fetchResult.attemptCount || 1
  })
}

const mergeExtractedData = (aggregateResult = {}, extractedData = {}, pageUrl = '') => {
  const previousPhones = new Set(aggregateResult.phones || [])
  const previousAddresses = new Set(aggregateResult.addresses || [])
  const previousEmails = new Set(aggregateResult.emails || [])
  const previousCompanyNames = new Set(aggregateResult.companyNames || [])
  const previousSocialEntries = new Map(
    Object.entries(aggregateResult.socialLinks || {})
  )

  aggregateResult.phones = uniqueArray([
    ...aggregateResult.phones,
    ...(extractedData.phones || [])
  ])

  aggregateResult.addresses = uniqueArray([
    ...aggregateResult.addresses,
    ...(extractedData.addresses || [])
  ])

  aggregateResult.emails = uniqueArray([
    ...aggregateResult.emails,
    ...(extractedData.emails || [])
  ])

  aggregateResult.companyNames = uniqueArray([
    ...aggregateResult.companyNames,
    ...(extractedData.companyNames || [])
  ])

  aggregateResult.socialLinks = mergeSocialLinks(
    aggregateResult.socialLinks,
    extractedData.socialLinks || {}
  )

  if (!aggregateResult.signalSources) {
    aggregateResult.signalSources = {
      phones: [],
      socialLinks: {},
      addresses: [],
      emails: [],
      companyNames: []
    }
  }

  for (const phone of extractedData.phones || []) {
    if (phone && !previousPhones.has(phone)) {
      aggregateResult.signalSources.phones.push({
        value: phone,
        sourceUrl: pageUrl
      })
    }
  }

  for (const address of extractedData.addresses || []) {
    if (address && !previousAddresses.has(address)) {
      aggregateResult.signalSources.addresses.push({
        value: address,
        sourceUrl: pageUrl
      })
    }
  }

  for (const email of extractedData.emails || []) {
    if (email && !previousEmails.has(email)) {
      aggregateResult.signalSources.emails.push({
        value: email,
        sourceUrl: pageUrl
      })
    }
  }

  for (const companyName of extractedData.companyNames || []) {
    if (companyName && !previousCompanyNames.has(companyName)) {
      aggregateResult.signalSources.companyNames.push({
        value: companyName,
        sourceUrl: pageUrl
      })
    }
  }

  for (const [platform, url] of Object.entries(extractedData.socialLinks || {})) {
    const previousValue = previousSocialEntries.get(platform)

    if (!previousValue && url) {
      aggregateResult.signalSources.socialLinks[platform] = {
        value: url,
        sourceUrl: pageUrl
      }
    }
  }
}

const buildPageUrl = (path = '', workingBaseUrl = '') => {
  if (!workingBaseUrl) return null

  try {
    return new URL(path || '/', workingBaseUrl).toString()
  } catch (_error) {
    return null
  }
}

const crawlSingleWebsite = async (website) => {
  const siteStartedAt = Date.now()
  const candidateBaseUrls = buildCandidateBaseUrls(website)
  const domain = extractDomain(website)

  if (!candidateBaseUrls.length || !domain) {
    return buildEmptyCrawlResult(website, null, null)
  }

  const preflightResult = buildEmptyCrawlResult(
    website,
    normalizeUrl(website),
    domain
  )

  let workingBaseUrl = null
  let homepageHtml = null
  let homepageFetchResult = null

  for (const candidateBaseUrl of candidateBaseUrls) {
    if (hasExceededTimeBudget(siteStartedAt)) {
      preflightResult.crawlMetadata.crawlDurationMs = getElapsedTimeMs(siteStartedAt)
      preflightResult.crawlMetadata.stoppedEarly = true
      preflightResult.crawlMetadata.stopReason = 'time_budget_exceeded_before_homepage'
      preflightResult.crawlMetadata.timeBudgetExceeded = true
      return preflightResult
    }

    const response = await fetchPage(candidateBaseUrl)
    registerFetchResult(preflightResult, candidateBaseUrl, response)

    if (!response?.success || !response?.html) {
      continue
    }

    workingBaseUrl = normalizeUrl(response.finalUrl || candidateBaseUrl) || candidateBaseUrl
    homepageHtml = response.html
    homepageFetchResult = response
    break
  }

  if (!workingBaseUrl || !homepageHtml || !homepageFetchResult) {
    preflightResult.crawlMetadata.crawlDurationMs = getElapsedTimeMs(siteStartedAt)
    return preflightResult
  }

  const aggregateResult = buildEmptyCrawlResult(website, workingBaseUrl, domain)
  aggregateResult.crawlMetadata = preflightResult.crawlMetadata
  aggregateResult.crawled = true

  const homepageUrl = buildPageUrl('', workingBaseUrl)

  if (homepageUrl && !aggregateResult.pagesVisited.includes(homepageUrl)) {
    aggregateResult.pagesVisited.push(homepageUrl)

    const homepageExtractedData = extractCompanyDataFromHtml(homepageHtml, homepageUrl)
    mergeExtractedData(aggregateResult, homepageExtractedData, homepageUrl)

    if (hasEnoughSignals(aggregateResult, homepageUrl)) {
      aggregateResult.crawlMetadata.crawlDurationMs = getElapsedTimeMs(siteStartedAt)
      aggregateResult.crawlMetadata.stoppedEarly = true
      aggregateResult.crawlMetadata.stopReason = 'enough_signals'
      return aggregateResult
    }
  }

  const discoveredPaths = extractPriorityPathsFromHtml(homepageHtml, workingBaseUrl)

  const nonHomepagePaths = uniqueArray([
    ...COMMON_PATHS.filter((path) => path !== ''),
    ...discoveredPaths.filter((path) => path !== '')
  ])
    .sort((left, right) => scoreDiscoveredPath(right) - scoreDiscoveredPath(left))
    .slice(0, Math.max(MAX_PAGES_PER_SITE - 1, 0))

  const pathsToVisit = ['', ...nonHomepagePaths]

  for (const path of pathsToVisit) {
    if (path === '') {
      continue
    }

    if (hasExceededTimeBudget(siteStartedAt)) {
      aggregateResult.crawlMetadata.crawlDurationMs = getElapsedTimeMs(siteStartedAt)
      aggregateResult.crawlMetadata.stoppedEarly = true
      aggregateResult.crawlMetadata.stopReason = 'time_budget_exceeded'
      aggregateResult.crawlMetadata.timeBudgetExceeded = true
      break
    }

    const pageUrl = buildPageUrl(path, workingBaseUrl)

    if (!pageUrl) {
      continue
    }

    if (isSkippableResourceUrl(pageUrl)) {
      continue
    }

    if (aggregateResult.pagesVisited.includes(pageUrl)) {
      continue
    }

    const response = await fetchPage(pageUrl)

    registerFetchResult(aggregateResult, pageUrl, response)

    if (!response?.success || !response?.html) {
      continue
    }

    aggregateResult.pagesVisited.push(pageUrl)

    const extractedData = extractCompanyDataFromHtml(response.html, pageUrl)
    mergeExtractedData(aggregateResult, extractedData, pageUrl)

    if (hasEnoughSignals(aggregateResult, pageUrl)) {
      aggregateResult.crawlMetadata.crawlDurationMs = getElapsedTimeMs(siteStartedAt)
      aggregateResult.crawlMetadata.stoppedEarly = true
      aggregateResult.crawlMetadata.stopReason = 'enough_signals'
      break
    }
  }

  aggregateResult.crawlMetadata.crawlDurationMs = getElapsedTimeMs(siteStartedAt)

  return aggregateResult
}

const crawlWebsites = async (websites = []) => {
  const concurrency = Number(process.env.CRAWL_CONCURRENCY || 25)
  const limit = pLimit(concurrency)

  const tasks = websites.map((website) => {
    return limit(() => crawlSingleWebsite(website))
  })

  return Promise.all(tasks)
}

export {
  crawlWebsites,
  crawlSingleWebsite,
  fetchPage,
  extractPriorityPathsFromHtml
}