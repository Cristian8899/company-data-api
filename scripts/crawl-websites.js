import dotenv from 'dotenv'
import libs from '../lib/index.js'

dotenv.config()

const resolveWebsiteValue = (row = {}) => {
  return (
    row.domain ||
    row.website ||
    row.url ||
    row.site ||
    Object.values(row)[0] ||
    null
  )
}

const chunkArray = (values = [], size = 100) => {
  if (!Array.isArray(values) || size <= 0) {
    return []
  }

  const chunks = []

  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size))
  }

  return chunks
}

const buildAnalysis = (results = [], crawlDurationMs = 0) => {
  const crawlAnalysis = libs.analysis.buildCrawlAnalysis(results)
  const coverageRate = crawlAnalysis.coverage?.coverageRate || 0
  const phoneFillRate = crawlAnalysis.fillRates?.phoneFillRate || 0
  const socialFillRate = crawlAnalysis.fillRates?.socialFillRate || 0
  const addressFillRate = crawlAnalysis.fillRates?.addressFillRate || 0
  const totalWebsites = crawlAnalysis.coverage?.totalWebsites || 0

  return {
    totalWebsites,
    crawledWebsites: crawlAnalysis.coverage?.crawledWebsites || 0,
    totalPagesVisited: crawlAnalysis.pageStats?.totalPagesVisited || 0,
    averagePagesPerWebsite: crawlAnalysis.pageStats?.averagePagesPerWebsite || 0,
    averagePagesPerCrawledWebsite: crawlAnalysis.pageStats?.averagePagesPerCrawledWebsite || 0,
    crawlDurationMs,
    crawlDurationSeconds: Number((crawlDurationMs / 1000).toFixed(2)),
    averageTimePerWebsiteMs: totalWebsites
      ? Number((crawlDurationMs / totalWebsites).toFixed(2))
      : 0,
    websitesPerSecond: crawlDurationMs
      ? Number((totalWebsites / (crawlDurationMs / 1000)).toFixed(2))
      : 0,
    coverage: `${coverageRate.toFixed(2)}%`,
    fillRates: {
      phones: `${phoneFillRate.toFixed(2)}%`,
      socialLinks: `${socialFillRate.toFixed(2)}%`,
      addresses: `${addressFillRate.toFixed(2)}%`
    },
    fetchStats: crawlAnalysis.fetchStats || {
      totalFetchAttempts: 0,
      successfulFetches: 0,
      failedFetches: 0,
      retriedFetches: 0,
      averageFetchAttemptsPerWebsite: 0,
      averageFetchAttemptsPerSuccessfulWebsite: 0,
      failureReasons: {}
    }
  }
}

const main = async () => {
  try {
    const inputFile = process.env.INPUT_WEBSITES_FILE
    const outputFile = process.env.CRAWLED_OUTPUT_FILE
    const crawlBatchSize = Number(process.env.CRAWL_BATCH_SIZE || 100)

    if (!libs.csv.fileExists(inputFile)) {
      throw new Error(`Input file not found: ${inputFile}`)
    }

    const rows = await libs.csv.readCsv(inputFile)

    const websites = rows
      .map((row) => resolveWebsiteValue(row))
      .filter(Boolean)

    console.log(`Found ${websites.length} websites to crawl...`)

    const websiteBatches = chunkArray(websites, crawlBatchSize)
    const crawlResults = []
    const crawlStartedAt = Date.now()

    for (let index = 0; index < websiteBatches.length; index += 1) {
      const batch = websiteBatches[index]
      const batchStartedAt = Date.now()

      console.log(
        `Processing batch ${index + 1}/${websiteBatches.length} (${batch.length} websites)...`
      )

      const batchResults = await libs.crawler.crawlWebsites(batch)
      const batchDurationMs = Date.now() - batchStartedAt

      crawlResults.push(...batchResults)

      console.log(
        `Batch ${index + 1}/${websiteBatches.length} completed in ${Number((batchDurationMs / 1000).toFixed(2))}s`
      )
    }

    const crawlDurationMs = Date.now() - crawlStartedAt

    libs.csv.writeJson(outputFile, crawlResults)

    const analysis = buildAnalysis(crawlResults, crawlDurationMs)

    console.log('Crawl completed.')
    console.log(`Output saved to: ${outputFile}`)
    console.log('Analysis summary:')
    console.log(JSON.stringify(analysis, null, 2))
  } catch (error) {
    console.error('Crawl script failed:', error.message)
    process.exit(1)
  }
}

main()