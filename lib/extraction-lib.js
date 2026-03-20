import * as cheerio from 'cheerio'
import {
  normalizePhone,
  normalizeSocialUrl,
  normalizeFacebookUrl
} from './normalization-lib.js'

const PHONE_REGEX =
  /(\+?\d{1,3}[\s().-]*)?(\(?\d{2,4}\)?[\s().-]*)?\d{3,4}[\s().-]*\d{3,4}/g

const EMAIL_REGEX =
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi

const SOCIAL_HOSTS = {
  facebook: ['facebook.com', 'fb.com'],
  linkedin: ['linkedin.com'],
  twitter: ['twitter.com', 'x.com'],
  instagram: ['instagram.com'],
  youtube: ['youtube.com', 'youtu.be'],
  tiktok: ['tiktok.com']
}

const ADDRESS_PATTERNS = [
  /\d{1,6}\s+[A-Za-z0-9.'\-\s]+,\s*[A-Za-z.'\-\s]+,\s*[A-Z]{2}\s+\d{4,10}/g,
  /\d{1,6}\s+[A-Za-z0-9.'\-\s]+,\s*[A-Za-z.'\-\s]+,\s*[A-Za-z.'\-\s]+,\s*\d{4,10}/g
]

const ADDRESS_SELECTORS = [
  'address',
  '[itemprop="address"]',
  '.address',
  '.location',
  '.contact-address',
  '.footer-address',
  '.contact',
  '.contact-us',
  '.footer',
  '[class*="address"]',
  '[class*="location"]',
  '[class*="contact"]',
  '[class*="footer"]'
]

const CONTACT_TEXT_KEYWORDS = [
  'address',
  'headquarters',
  'office',
  'location',
  'locations',
  'find us',
  'visit us',
  'contact'
]

const NOISY_ADDRESS_FRAGMENTS = [
  'privacy policy',
  'terms of service',
  'all rights reserved',
  'cookie policy',
  'subscribe',
  'newsletter',
  'follow us',
  'sign up',
  'login',
  'log in'
]

const NOISY_COMPANY_NAME_FRAGMENTS = [
  'contact us',
  'about us',
  'welcome',
  'home',
  'homepage',
  'privacy policy',
  'terms of service',
  'cookie policy',
  'sign in',
  'log in'
]

const KEYWORD_SECTION_SELECTORS = [
  'address',
  'footer',
  '[class*="contact"]',
  '[class*="address"]',
  '[class*="location"]',
  '[id*="contact"]',
  '[id*="address"]',
  '[id*="location"]',
  '[itemprop="address"]'
]

const uniqueArray = (values = []) => {
  return [...new Set(values.filter(Boolean))]
}

const detectSocialPlatform = (hostname = '') => {
  const normalizedHostname = hostname.replace(/^www\./i, '').toLowerCase()

  for (const [platform, hosts] of Object.entries(SOCIAL_HOSTS)) {
    if (hosts.some((host) => normalizedHostname.includes(host))) {
      return platform
    }
  }

  return null
}

const normalizeJsonLdAddress = (address = {}) => {
  if (!address || typeof address !== 'object') return null

  const parts = [
    address.streetAddress,
    address.addressLocality,
    address.addressRegion,
    address.postalCode,
    address.addressCountry
  ]
    .filter(Boolean)
    .map((value) => String(value).trim())
    .filter(Boolean)

  return parts.length ? parts.join(', ') : null
}

const cleanAddressText = (value = '') => {
  if (!value || typeof value !== 'string') return null

  const normalizedValue = value
    .replace(/\s+/g, ' ')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s*\|\s*/g, ', ')
    .replace(/\s*;\s*/g, ', ')
    .trim()

  if (!normalizedValue || normalizedValue.length < 10) {
    return null
  }

  return normalizedValue
}

const cleanCompanyName = (value = '') => {
  if (!value || typeof value !== 'string') return null

  const normalizedValue = value
    .replace(/\s+/g, ' ')
    .replace(/\s*[|\-–—]\s*(home|official site|official website|welcome).*$/i, '')
    .replace(/\s*[|\-–—]\s*(contact us|about us|privacy policy|terms of service).*$/i, '')
    .trim()

  if (!normalizedValue || normalizedValue.length < 2 || normalizedValue.length > 120) {
    return null
  }

  const loweredValue = normalizedValue.toLowerCase()

  if (NOISY_COMPANY_NAME_FRAGMENTS.some((fragment) => loweredValue === fragment)) {
    return null
  }

  if (
    NOISY_COMPANY_NAME_FRAGMENTS.some((fragment) => loweredValue.startsWith(`${fragment} `)) ||
    NOISY_COMPANY_NAME_FRAGMENTS.some((fragment) => loweredValue.endsWith(` ${fragment}`))
  ) {
    return null
  }

  return normalizedValue
}

const isLikelyValidPhone = (value = '') => {
  if (!value || typeof value !== 'string') return false

  const digitCount = (value.match(/\d/g) || []).length
  const digitsOnly = value.replace(/[^\d]/g, '')

  if (digitCount < 7 || digitCount > 15) {
    return false
  }

  if (/^(?:0{7,}|1{7,}|2{7,}|3{7,}|4{7,}|5{7,}|6{7,}|7{7,}|8{7,}|9{7,})$/.test(digitsOnly)) {
    return false
  }

  if (/^\d{4}[-/]\d{2}[-/]\d{2}$/.test(value) || /^\d{2}[-/]\d{2}[-/]\d{4}$/.test(value)) {
    return false
  }

  return true
}

const isLikelyAddress = (value = '') => {
  if (!value || typeof value !== 'string') return false

  const normalizedValue = value.toLowerCase()
  const digitCount = (value.match(/\d/g) || []).length

  if (normalizedValue.length < 10 || normalizedValue.length > 250) {
    return false
  }

  if (digitCount < 1) {
    return false
  }

  if (NOISY_ADDRESS_FRAGMENTS.some((fragment) => normalizedValue.includes(fragment))) {
    return false
  }

  const hasKeyword = CONTACT_TEXT_KEYWORDS.some((keyword) => normalizedValue.includes(keyword))
  const hasComma = normalizedValue.includes(',')
  const hasPostalCode = /\b\d{4,10}\b/.test(normalizedValue)

  return hasKeyword || hasComma || hasPostalCode
}

const isLikelyAddressCandidate = (value = '') => {
  if (!value || typeof value !== 'string') return false

  const normalizedValue = value.toLowerCase()

  if (!isLikelyAddress(value)) {
    return false
  }

  if (
    normalizedValue.includes('@') ||
    normalizedValue.includes('http://') ||
    normalizedValue.includes('https://')
  ) {
    return false
  }

  const commaCount = (value.match(/,/g) || []).length
  const hasStreetNumber = /\b\d{1,6}\b/.test(value)

  return hasStreetNumber || commaCount >= 1
}

const isLikelySocialProfileUrl = (url = '', platform = '') => {
  if (!url || !platform) return false

  const normalizedUrl = url.toLowerCase()

  if (
    normalizedUrl.includes('/share') ||
    normalizedUrl.includes('/sharer') ||
    normalizedUrl.includes('/intent/') ||
    normalizedUrl.includes('/intent?') ||
    normalizedUrl.includes('/home') ||
    normalizedUrl.includes('/hashtag/') ||
    normalizedUrl.includes('/search') ||
    normalizedUrl.includes('/dialog/') ||
    normalizedUrl.includes('/posts/') ||
    normalizedUrl.includes('/status/') ||
    normalizedUrl.includes('/reel/') ||
    normalizedUrl.includes('/watch?') ||
    normalizedUrl.includes('/share?')
  ) {
    return false
  }

  const genericPaths = {
    facebook: [
      'https://facebook.com',
      'https://facebook.com/',
      'https://facebook.com/sharer.php'
    ],
    linkedin: [
      'https://linkedin.com',
      'https://linkedin.com/',
      'https://linkedin.com/company',
      'https://linkedin.com/in'
    ],
    twitter: [
      'https://twitter.com',
      'https://twitter.com/',
      'https://x.com',
      'https://x.com/'
    ],
    instagram: [
      'https://instagram.com',
      'https://instagram.com/'
    ],
    youtube: [
      'https://youtube.com',
      'https://youtube.com/',
      'https://youtu.be',
      'https://youtu.be/'
    ],
    tiktok: [
      'https://tiktok.com',
      'https://tiktok.com/'
    ]
  }

  return !(genericPaths[platform] || []).includes(normalizedUrl)
}

const extractPhonesFromText = (text = '') => {
  const matches = text.match(PHONE_REGEX) || []

  const normalizedPhones = matches
    .map((match) => normalizePhone(match))
    .filter((phone) => phone && isLikelyValidPhone(phone))

  return uniqueArray(normalizedPhones)
}

const extractEmailsFromText = (text = '') => {
  const matches = text.match(EMAIL_REGEX) || []

  return uniqueArray(
    matches
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean)
  )
}

const extractPhonesFromTelLinks = ($) => {
  const phones = []

  $('a[href^="tel:"]').each((_, element) => {
    const rawHref = ($(element).attr('href') || '').trim()
    if (!rawHref) return

    const rawPhone = rawHref.replace(/^tel:/i, '').trim()
    const normalizedPhone = normalizePhone(rawPhone)

    if (normalizedPhone && isLikelyValidPhone(normalizedPhone)) {
      phones.push(normalizedPhone)
    }
  })

  return uniqueArray(phones)
}

const extractEmailsFromMailtoLinks = ($) => {
  const emails = []

  $('a[href^="mailto:"]').each((_, element) => {
    const rawHref = ($(element).attr('href') || '').trim()
    if (!rawHref) return

    const email = rawHref
      .replace(/^mailto:/i, '')
      .split('?')[0]
      .trim()
      .toLowerCase()

    if (email) {
      emails.push(email)
    }
  })

  return uniqueArray(emails)
}

const extractAddressesFromText = (text = '') => {
  const addresses = []

  for (const pattern of ADDRESS_PATTERNS) {
    const matches = text.match(pattern) || []
    addresses.push(
      ...matches
        .map((match) => cleanAddressText(match))
        .filter((address) => address && isLikelyAddressCandidate(address))
    )
  }

  return uniqueArray(addresses)
}

const extractAddressesFromHtml = ($) => {
  const addresses = []

  for (const selector of ADDRESS_SELECTORS) {
    $(selector).each((_, element) => {
      const addressText = cleanAddressText(
        $(element).text().replace(/\s+/g, ' ').trim()
      )

      if (!addressText) {
        return
      }

      if (addressText.length > 250) {
        return
      }

      if (addressText && isLikelyAddressCandidate(addressText)) {
        addresses.push(addressText)
      }
    })
  }

  return uniqueArray(addresses)
}

const extractAddressesFromKeywordSections = ($) => {
  const addresses = []

  for (const selector of KEYWORD_SECTION_SELECTORS) {
    $(selector).each((_, element) => {
      const elementText = $(element).text().replace(/\s+/g, ' ').trim()

      if (!elementText || elementText.length < 10 || elementText.length > 250) {
        return
      }

      const normalizedText = elementText.toLowerCase()

      const hasKeyword = CONTACT_TEXT_KEYWORDS.some((keyword) => normalizedText.includes(keyword))
      if (!hasKeyword) {
        return
      }

      const cleanedText = cleanAddressText(elementText)

      if (cleanedText && isLikelyAddressCandidate(cleanedText)) {
        addresses.push(cleanedText)
      }
    })
  }

  return uniqueArray(addresses)
}

const extractCompanyNamesFromMeta = ($) => {
  const names = []

  const title = cleanCompanyName($('title').first().text())
  const ogSiteName = cleanCompanyName($('meta[property="og:site_name"]').attr('content') || '')
  const applicationName = cleanCompanyName($('meta[name="application-name"]').attr('content') || '')
  const appleAppTitle = cleanCompanyName($('meta[name="apple-mobile-web-app-title"]').attr('content') || '')

  if (ogSiteName) names.push(ogSiteName)
  if (applicationName) names.push(applicationName)
  if (appleAppTitle) names.push(appleAppTitle)
  if (title) names.push(title)

  return uniqueArray(names)
}

const extractSocialLinksFromHtml = ($, baseUrl, rootSelector = null) => {
  const socialLinks = {}
  const scope = rootSelector ? $(rootSelector) : $('a[href]')

  scope.each((_, element) => {
    const target = rootSelector ? $(element).find('a[href]') : $(element)

    target.each((__, linkElement) => {
      const rawHref = ($(linkElement).attr('href') || '').trim()
      if (!rawHref) return

      try {
        const absoluteUrl = new URL(rawHref, baseUrl).toString()
        const hostname = new URL(absoluteUrl).hostname
        const platform = detectSocialPlatform(hostname)

        if (!platform) return

        if (platform === 'facebook') {
          const normalizedFacebook = normalizeFacebookUrl(absoluteUrl)
          if (
            normalizedFacebook &&
            !socialLinks.facebook &&
            isLikelySocialProfileUrl(normalizedFacebook, platform)
          ) {
            socialLinks.facebook = normalizedFacebook
          }
          return
        }

        const normalizedSocial = normalizeSocialUrl(absoluteUrl)
        if (
          normalizedSocial &&
          !socialLinks[platform] &&
          isLikelySocialProfileUrl(normalizedSocial, platform)
        ) {
          socialLinks[platform] = normalizedSocial
        }
      } catch (_error) {
        // ignore invalid hrefs
      }
    })
  })

  return socialLinks
}

const mergeSocialLinks = (target = {}, source = {}) => {
  for (const [platform, url] of Object.entries(source)) {
    if (!target[platform] && url) {
      target[platform] = url
    }
  }

  return target
}

const safeJsonParse = (value = '') => {
  try {
    return JSON.parse(value)
  } catch (_error) {
    return null
  }
}

const extractDataFromJsonLdNode = (node = {}) => {
  const phones = []
  const addresses = []
  const socialLinks = {}
  const companyNames = []
  const emails = []

  if (!node || typeof node !== 'object') {
    return {
      phones,
      addresses,
      socialLinks,
      companyNames,
      emails
    }
  }

  const nodeName = cleanCompanyName(node.name || '')
  if (nodeName) {
    companyNames.push(nodeName)
  }

  const emailValues = Array.isArray(node.email)
    ? node.email
    : [node.email]

  emailValues
    .filter(Boolean)
    .forEach((email) => {
      const normalizedEmail = String(email)
        .replace(/^mailto:/i, '')
        .trim()
        .toLowerCase()

      if (normalizedEmail) {
        emails.push(normalizedEmail)
      }
    })

  const telephoneValues = Array.isArray(node.telephone)
    ? node.telephone
    : [node.telephone]

  telephoneValues
    .filter(Boolean)
    .forEach((telephone) => {
      const normalizedPhone = normalizePhone(String(telephone))
      if (normalizedPhone && isLikelyValidPhone(normalizedPhone)) {
        phones.push(normalizedPhone)
      }
    })

  const sameAsValues = Array.isArray(node.sameAs)
    ? node.sameAs
    : [node.sameAs]

  sameAsValues
    .filter(Boolean)
    .forEach((url) => {
      try {
        const parsedUrl = new URL(String(url))
        const platform = detectSocialPlatform(parsedUrl.hostname)

        if (!platform) return

        if (platform === 'facebook') {
          const normalizedFacebook = normalizeFacebookUrl(parsedUrl.toString())
          if (
            normalizedFacebook &&
            !socialLinks.facebook &&
            isLikelySocialProfileUrl(normalizedFacebook, platform)
          ) {
            socialLinks.facebook = normalizedFacebook
          }
          return
        }

        const normalizedSocial = normalizeSocialUrl(parsedUrl.toString())
        if (
          normalizedSocial &&
          !socialLinks[platform] &&
          isLikelySocialProfileUrl(normalizedSocial, platform)
        ) {
          socialLinks[platform] = normalizedSocial
        }
      } catch (_error) {
        // ignore invalid urls
      }
    })

  if (node.address) {
    const addressValues = Array.isArray(node.address)
      ? node.address
      : [node.address]

    addressValues.forEach((address) => {
      if (typeof address === 'string') {
        const normalizedAddress = cleanAddressText(address)

        if (normalizedAddress && isLikelyAddressCandidate(normalizedAddress)) {
          addresses.push(normalizedAddress)
        }

        return
      }

      const normalizedAddress = normalizeJsonLdAddress(address)
      const cleanedAddress = cleanAddressText(normalizedAddress || '')

      if (cleanedAddress && isLikelyAddressCandidate(cleanedAddress)) {
        addresses.push(cleanedAddress)
      }
    })
  }

  return {
    phones: uniqueArray(phones),
    addresses: uniqueArray(addresses),
    socialLinks,
    companyNames: uniqueArray(companyNames),
    emails: uniqueArray(emails)
  }
}

const extractDataFromJsonLd = ($) => {
  const phones = []
  const addresses = []
  const socialLinks = {}
  const companyNames = []
  const emails = []

  $('script[type="application/ld+json"]').each((_, element) => {
    const rawJson = $(element).html()
    if (!rawJson) return

    const parsedJson = safeJsonParse(rawJson)
    if (!parsedJson) return

    const nodes = Array.isArray(parsedJson)
      ? parsedJson
      : [parsedJson]

    nodes.forEach((node) => {
      const extractedData = extractDataFromJsonLdNode(node)

      phones.push(...(extractedData.phones || []))
      addresses.push(...(extractedData.addresses || []))
      companyNames.push(...(extractedData.companyNames || []))
      emails.push(...(extractedData.emails || []))
      mergeSocialLinks(socialLinks, extractedData.socialLinks || {})

      if (Array.isArray(node['@graph'])) {
        node['@graph'].forEach((graphNode) => {
          const graphData = extractDataFromJsonLdNode(graphNode)

          phones.push(...(graphData.phones || []))
          addresses.push(...(graphData.addresses || []))
          companyNames.push(...(graphData.companyNames || []))
          emails.push(...(graphData.emails || []))
          mergeSocialLinks(socialLinks, graphData.socialLinks || {})
        })
      }
    })
  })

  return {
    phones: uniqueArray(phones),
    addresses: uniqueArray(addresses),
    socialLinks,
    companyNames: uniqueArray(companyNames),
    emails: uniqueArray(emails)
  }
}

const extractCompanyDataFromHtml = (html = '', baseUrl = '') => {
  if (!html || typeof html !== 'string') {
    return {
      phones: [],
      socialLinks: {},
      addresses: [],
      emails: [],
      companyNames: []
    }
  }

  const $ = cheerio.load(html)
  const pageText = $('body').text().replace(/\s+/g, ' ').trim()
  const footerText = $('footer').text().replace(/\s+/g, ' ').trim()
  const addressText = $('address').text().replace(/\s+/g, ' ').trim()

  const phonesFromText = extractPhonesFromText(pageText)
  const phonesFromFooter = extractPhonesFromText(footerText)
  const phonesFromAddress = extractPhonesFromText(addressText)
  const phonesFromTelLinks = extractPhonesFromTelLinks($)

  const emailsFromText = extractEmailsFromText(pageText)
  const emailsFromFooter = extractEmailsFromText(footerText)
  const emailsFromMailtoLinks = extractEmailsFromMailtoLinks($)

  const addressesFromText = extractAddressesFromText(pageText)
  const addressesFromFooter = extractAddressesFromText(footerText)
  const addressesFromAddressText = extractAddressesFromText(addressText)
  const addressesFromHtml = extractAddressesFromHtml($)
  const addressesFromKeywordSections = extractAddressesFromKeywordSections($)

  const companyNamesFromMeta = extractCompanyNamesFromMeta($)

  const socialLinksFromHtml = extractSocialLinksFromHtml($, baseUrl)
  const socialLinksFromFooter = extractSocialLinksFromHtml($, baseUrl, 'footer')
  const jsonLdData = extractDataFromJsonLd($)

  const phones = uniqueArray([
    ...phonesFromTelLinks,
    ...(jsonLdData.phones || []),
    ...phonesFromFooter,
    ...phonesFromAddress,
    ...phonesFromText
  ])

  const emails = uniqueArray([
    ...emailsFromMailtoLinks,
    ...(jsonLdData.emails || []),
    ...emailsFromFooter,
    ...emailsFromText
  ])

  const addresses = uniqueArray([
    ...(jsonLdData.addresses || []),
    ...addressesFromHtml,
    ...addressesFromKeywordSections,
    ...addressesFromAddressText,
    ...addressesFromFooter,
    ...addressesFromText
  ])

  const companyNames = uniqueArray([
    ...(jsonLdData.companyNames || []),
    ...companyNamesFromMeta
  ])

  const socialLinks = {
    ...socialLinksFromHtml,
    ...socialLinksFromFooter,
    ...(jsonLdData.socialLinks || {})
  }

  return {
    phones,
    socialLinks,
    addresses,
    emails,
    companyNames
  }
}

export {
  extractCompanyDataFromHtml,
  extractPhonesFromText,
  extractPhonesFromTelLinks,
  extractAddressesFromText,
  extractAddressesFromHtml,
  extractSocialLinksFromHtml,
  extractDataFromJsonLd,
  extractEmailsFromText,
  extractEmailsFromMailtoLinks,
  extractCompanyNamesFromMeta
}