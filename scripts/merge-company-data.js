import dotenv from 'dotenv'
import libs from '../lib/index.js'

dotenv.config()

const splitAllAvailableNames = (value = '') => {
  if (!value || typeof value !== 'string') return []

  return [...new Set(
    value
      .split('|')
      .map((item) => item.trim())
      .filter(Boolean)
  )]
}

const uniqueArray = (values = []) => {
  return [...new Set((values || []).filter(Boolean))]
}

const cleanSignalArray = (values = [], maxItems = 10) => {
  return uniqueArray(values).slice(0, maxItems)
}

const buildMergedCompanyProfile = (companyRow = {}, crawledRow = {}, index = 0) => {
  const domain = (companyRow.domain || crawledRow.domain || '').trim().toLowerCase()

  const commercialName = (companyRow.company_commercial_name || '').trim()
  const legalName = (companyRow.company_legal_name || '').trim()
  const allAvailableNamesRaw = companyRow.company_all_available_names || ''

  const allAvailableNames = splitAllAvailableNames(allAvailableNamesRaw)
  const crawledCompanyNames = cleanSignalArray(crawledRow.companyNames || [], 5)

  const primaryCompanyName =
    commercialName ||
    legalName ||
    allAvailableNames[0] ||
    crawledCompanyNames[0] ||
    domain ||
    null

  const normalizedPrimaryCompanyName = libs.normalization.normalizeName(primaryCompanyName)

  const mergedAllAvailableNames = cleanSignalArray([
    ...allAvailableNames,
    ...crawledCompanyNames
  ], 10)

  const normalizedAllNames = [
    ...new Set(
      mergedAllAvailableNames
        .map((name) => libs.normalization.normalizeName(name))
        .filter(Boolean)
    )
  ]

  const normalizedWebsite = crawledRow.normalizedWebsite || libs.normalization.normalizeUrl(domain)
  const normalizedFacebook = libs.normalization.normalizeFacebookUrl(
    crawledRow.socialLinks?.facebook || ''
  )

  return {
    id: index + 1,
    domain,
    website: normalizedWebsite,
    companyName: primaryCompanyName,
    companyCommercialName: commercialName || null,
    companyLegalName: legalName || null,
    companyAllAvailableNames: mergedAllAvailableNames,
    normalizedCompanyName: normalizedPrimaryCompanyName,
    normalizedAllAvailableNames: normalizedAllNames,
    phones: cleanSignalArray(crawledRow.phones || [], 5),
    socialLinks: {
      ...(crawledRow.socialLinks || {}),
      facebook: normalizedFacebook || null
    },
    addresses: cleanSignalArray(crawledRow.addresses || [], 3),
    emails: cleanSignalArray(crawledRow.emails || [], 5),
    crawled: Boolean(crawledRow.crawled),
    pagesVisited: crawledRow.pagesVisited || [],
    signalSources: crawledRow.signalSources || {
      phones: [],
      socialLinks: {},
      addresses: [],
      emails: [],
      companyNames: []
    }
  }
}

const main = async () => {
  try {
    const companyNamesFile = process.env.INPUT_COMPANY_NAMES_FILE
    const crawledOutputFile = process.env.CRAWLED_OUTPUT_FILE
    const mergedOutputFile = process.env.MERGED_OUTPUT_FILE

    if (!libs.csv.fileExists(companyNamesFile)) {
      throw new Error(`Company names file not found: ${companyNamesFile}`)
    }

    if (!libs.csv.fileExists(crawledOutputFile)) {
      throw new Error(`Crawled output file not found: ${crawledOutputFile}`)
    }

    const companyRows = await libs.csv.readCsv(companyNamesFile)
    const crawledRows = libs.csv.readJson(crawledOutputFile)

    const crawledByDomain = new Map()

    for (const crawledRow of crawledRows) {
      const crawledDomain = (crawledRow.domain || '').trim().toLowerCase()
      if (crawledDomain) {
        crawledByDomain.set(crawledDomain, crawledRow)
      }
    }

    const mergedProfiles = companyRows.map((companyRow, index) => {
      const domain = (companyRow.domain || '').trim().toLowerCase()
      const crawledRow = crawledByDomain.get(domain) || {}

      return buildMergedCompanyProfile(companyRow, crawledRow, index)
    })

    libs.csv.writeJson(mergedOutputFile, mergedProfiles)

    console.log(`Merged ${mergedProfiles.length} company profiles.`)
    console.log(`Output saved to: ${mergedOutputFile}`)
  } catch (error) {
    console.error('Merge script failed:', error.message)
    process.exit(1)
  }
}

main()