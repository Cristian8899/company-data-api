import dotenv from 'dotenv'
import libs from '../lib/index.js'

dotenv.config()

const main = async () => {
  try {
    const mergedOutputFile = process.env.MERGED_OUTPUT_FILE

    if (!libs.csv.fileExists(mergedOutputFile)) {
      throw new Error(`Merged output file not found: ${mergedOutputFile}`)
    }

    const mergedProfiles = libs.csv.readJson(mergedOutputFile)

    console.log(`Loaded ${mergedProfiles.length} merged company profiles.`)

    const indexResult = await libs.elasticsearch.ensureCompaniesIndex()

    if (indexResult.created) {
      console.log(`Created Elasticsearch index: ${indexResult.index}`)
    } else {
      console.log(`Elasticsearch index already exists: ${indexResult.index}`)
    }

    const bulkResult = await libs.elasticsearch.bulkIndexCompanies(mergedProfiles)

    console.log('Indexing completed.')
    console.log(JSON.stringify(bulkResult, null, 2))
  } catch (error) {
    console.error('Index script failed:', error.message)
    process.exit(1)
  }
}

main()
