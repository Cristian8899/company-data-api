import dotenv from 'dotenv'
import { Client } from '@elastic/elasticsearch'

dotenv.config()

const elasticClient = new Client({
  node: process.env.ELASTIC_NODE || 'http://localhost:9200'
})

const getIndexName = () => {
  return process.env.ELASTIC_INDEX || 'companies'
}

const ensureCompaniesIndex = async () => {
  const index = getIndexName()
  const existsResponse = await elasticClient.indices.exists({ index })
  const exists = Boolean(existsResponse)

  if (exists) {
    return {
      created: false,
      index
    }
  }

  await elasticClient.indices.create({
    index,
    mappings: {
      properties: {
        id: { type: 'integer' },
        domain: { type: 'keyword' },
        website: { type: 'keyword' },

        companyName: {
          type: 'text',
          fields: {
            keyword: { type: 'keyword' }
          }
        },
        companyCommercialName: {
          type: 'text',
          fields: {
            keyword: { type: 'keyword' }
          }
        },
        companyLegalName: {
          type: 'text',
          fields: {
            keyword: { type: 'keyword' }
          }
        },

        companyAllAvailableNames: {
          type: 'text',
          fields: {
            keyword: { type: 'keyword' }
          }
        },

        normalizedCompanyName: {
          type: 'text',
          fields: {
            keyword: { type: 'keyword' }
          }
        },
        normalizedAllAvailableNames: {
          type: 'text',
          fields: {
            keyword: { type: 'keyword' }
          }
        },

        phones: { type: 'keyword' },

        socialLinks: {
          properties: {
            facebook: { type: 'keyword' },
            linkedin: { type: 'keyword' },
            twitter: { type: 'keyword' },
            instagram: { type: 'keyword' },
            youtube: { type: 'keyword' },
            tiktok: { type: 'keyword' }
          }
        },

        addresses: { type: 'text' },

        crawled: { type: 'boolean' },
        pagesVisited: { type: 'keyword' },

        signalSources: {
          properties: {
            phones: {
              properties: {
                value: { type: 'keyword' },
                sourceUrl: { type: 'keyword' }
              }
            },
            socialLinks: {
              properties: {
                facebook: {
                  properties: {
                    value: { type: 'keyword' },
                    sourceUrl: { type: 'keyword' }
                  }
                },
                linkedin: {
                  properties: {
                    value: { type: 'keyword' },
                    sourceUrl: { type: 'keyword' }
                  }
                },
                twitter: {
                  properties: {
                    value: { type: 'keyword' },
                    sourceUrl: { type: 'keyword' }
                  }
                },
                instagram: {
                  properties: {
                    value: { type: 'keyword' },
                    sourceUrl: { type: 'keyword' }
                  }
                },
                youtube: {
                  properties: {
                    value: { type: 'keyword' },
                    sourceUrl: { type: 'keyword' }
                  }
                },
                tiktok: {
                  properties: {
                    value: { type: 'keyword' },
                    sourceUrl: { type: 'keyword' }
                  }
                }
              }
            },
            addresses: {
              properties: {
                value: { type: 'keyword' },
                sourceUrl: { type: 'keyword' }
              }
            }
          }
        }
      }
    }
  })

  return {
    created: true,
    index
  }
}

const bulkIndexCompanies = async (companies = []) => {
  if (!Array.isArray(companies) || companies.length === 0) {
    return {
      success: true,
      indexedCount: 0
    }
  }

  const index = getIndexName()

  const operations = companies.flatMap((company) => [
    {
      index: {
        _index: index,
        _id: company.id
      }
    },
    company
  ])

  const response = await elasticClient.bulk({
    refresh: true,
    operations
  })

  const failedItems = (response.items || []).filter((item) => {
    const action = item.index || item.create || item.update
    return action?.error
  })

  return {
    success: failedItems.length === 0,
    indexedCount: companies.length - failedItems.length,
    failedCount: failedItems.length,
    failedItems
  }
}

const searchCompanyCandidates = async ({ query, size = 20 }) => {
  const index = getIndexName()

  const response = await elasticClient.search({
    index,
    size,
    query,
    sort: [
      { _score: 'desc' },
      { id: 'asc' }
    ]
  })

  return (response.hits?.hits || []).map((hit) => ({
    elasticScore: hit._score,
    ...hit._source
  }))
}

export {
  elasticClient,
  getIndexName,
  ensureCompaniesIndex,
  bulkIndexCompanies,
  searchCompanyCandidates
}