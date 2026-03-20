import dotenv from 'dotenv'
import libs from '../lib/index.js'

dotenv.config()

const main = async () => {
  try {
    const crawledOutputFile = process.env.CRAWLED_OUTPUT_FILE

    if (!libs.csv.fileExists(crawledOutputFile)) {
      throw new Error(`Crawled output file not found: ${crawledOutputFile}`)
    }

    const crawlResults = libs.csv.readJson(crawledOutputFile)
    const analysis = libs.analysis.buildCrawlAnalysis(crawlResults)

    console.log('Crawl analysis:')
    console.log(JSON.stringify(analysis, null, 2))
  } catch (error) {
    console.error('Analysis script failed:', error.message)
    process.exit(1)
  }
}

main()