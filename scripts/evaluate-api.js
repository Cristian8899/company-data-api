import dotenv from 'dotenv'
import libs from '../lib/index.js'

dotenv.config()

const resolveInputRow = (row = {}) => {
  return {
    name:
      row['input name'] ||
      row.name ||
      row.company_name ||
      row.company ||
      row.company_commercial_name ||
      null,

    website:
      row['input website'] ||
      row.website ||
      row.domain ||
      row.url ||
      null,

    phone:
      row['input phone'] ||
      row.phone ||
      row.phone_number ||
      row.telephone ||
      null,

    facebook_profile:
      row.input_facebook ||
      row.facebook_profile ||
      row.facebook ||
      row.facebook_url ||
      null
  }
}

const buildConfidenceBreakdown = (results = []) => {
  return results.reduce(
    (accumulator, item) => {
      if (!item.matched || !item.result?.confidence) {
        return accumulator
      }

      const confidence = item.result.confidence

      if (!accumulator[confidence]) {
        accumulator[confidence] = 0
      }

      accumulator[confidence] += 1
      return accumulator
    },
    {
      high: 0,
      medium: 0,
      low: 0
    }
  )
}

const calculateAverageMatchScore = (results = []) => {
  const matchedResults = results.filter((item) => item.matched && item.result?.matchScore !== null)

  if (!matchedResults.length) {
    return 0
  }

  const totalScore = matchedResults.reduce((sum, item) => {
    return sum + Number(item.result.matchScore || 0)
  }, 0)

  return Number((totalScore / matchedResults.length).toFixed(2))
}

const calculateInputAgreement = (input = {}, company = {}) => {
  const normalizedInputName = libs.normalization.normalizeName(input.name || '')
  const normalizedInputPhone = libs.normalization.normalizePhone(input.phone || '')
  const normalizedInputFacebook = libs.normalization.normalizeFacebookUrl(input.facebook_profile || '')
  const inputDomain = libs.normalization.extractDomain(input.website || '')

  const companyNormalizedName = company.normalizedCompanyName || libs.normalization.normalizeName(company.companyName || '')
  const companyNormalizedAllNames = company.normalizedAllAvailableNames || []
  const companyPhones = company.phones || []
  const companyFacebook = company.socialLinks?.facebook || null
  const companyDomain = company.domain || libs.normalization.extractDomain(company.website || '')

  const exactNameMatch =
    Boolean(normalizedInputName) &&
    (
      normalizedInputName === companyNormalizedName ||
      companyNormalizedAllNames.includes(normalizedInputName)
    )

  const partialNameMatch =
    Boolean(normalizedInputName) &&
    (
      (companyNormalizedName && (
        companyNormalizedName.includes(normalizedInputName) ||
        normalizedInputName.includes(companyNormalizedName)
      )) ||
      companyNormalizedAllNames.some((name) => {
        return name.includes(normalizedInputName) || normalizedInputName.includes(name)
      })
    )

  const exactPhoneMatch =
    Boolean(normalizedInputPhone) &&
    companyPhones.includes(normalizedInputPhone)

  const exactFacebookMatch =
    Boolean(normalizedInputFacebook) &&
    Boolean(companyFacebook) &&
    normalizedInputFacebook === companyFacebook

  const exactDomainMatch =
    Boolean(inputDomain) &&
    Boolean(companyDomain) &&
    inputDomain === companyDomain

  const agreementSignals = [
    exactDomainMatch,
    exactPhoneMatch,
    exactFacebookMatch,
    exactNameMatch,
    partialNameMatch
  ].filter(Boolean).length

  let agreementLevel = 'weak'

  if (exactDomainMatch || exactPhoneMatch || exactFacebookMatch || agreementSignals >= 2) {
    agreementLevel = 'strong'
  } else if (exactNameMatch || partialNameMatch) {
    agreementLevel = 'moderate'
  }

  return {
    exactDomainMatch,
    exactPhoneMatch,
    exactFacebookMatch,
    exactNameMatch,
    partialNameMatch,
    agreementSignals,
    agreementLevel
  }
}

const buildAgreementBreakdown = (results = []) => {
  return results.reduce(
    (accumulator, item) => {
      if (!item.matched || !item.result?.agreement?.agreementLevel) {
        return accumulator
      }

      const agreementLevel = item.result.agreement.agreementLevel

      if (!accumulator[agreementLevel]) {
        accumulator[agreementLevel] = 0
      }

      accumulator[agreementLevel] += 1
      return accumulator
    },
    {
      strong: 0,
      moderate: 0,
      weak: 0
    }
  )
}

const buildUnmatchedReasonBreakdown = (results = []) => {
  return results.reduce((accumulator, item) => {
    if (item.matched || !item.reason) {
      return accumulator
    }

    if (!accumulator[item.reason]) {
      accumulator[item.reason] = 0
    }

    accumulator[item.reason] += 1
    return accumulator
  }, {})
}

const buildFieldPresenceBreakdown = (results = []) => {
  return results.reduce((accumulator, item) => {
    const input = item.input || {}

    const hasName = Boolean(input.name)
    const hasWebsite = Boolean(input.website)
    const hasPhone = Boolean(input.phone)
    const hasFacebook = Boolean(input.facebook_profile)

    if (hasName) accumulator.name += 1
    if (hasWebsite) accumulator.website += 1
    if (hasPhone) accumulator.phone += 1
    if (hasFacebook) accumulator.facebook_profile += 1

    return accumulator
  }, {
    name: 0,
    website: 0,
    phone: 0,
    facebook_profile: 0
  })
}

const buildMatchQualityBreakdown = (results = []) => {
  return results.reduce((accumulator, item) => {
    if (!item.matched || !item.result) {
      return accumulator
    }

    const confidence = item.result.confidence || 'low'
    const agreementLevel = item.result.agreement?.agreementLevel || 'weak'
    const bucket = `${confidence}_${agreementLevel}`

    if (!accumulator[bucket]) {
      accumulator[bucket] = 0
    }

    accumulator[bucket] += 1
    return accumulator
  }, {})
}

const main = async () => {
  try {
    const inputFile = process.env.INPUT_API_SAMPLE_FILE
    const outputFile = process.env.EVALUATION_OUTPUT_FILE

    if (!libs.csv.fileExists(inputFile)) {
      throw new Error(`API sample input file not found: ${inputFile}`)
    }

    const rows = await libs.csv.readCsv(inputFile)

    console.log(`Loaded ${rows.length} API sample rows.`)

    const evaluationResults = []
    let matchedCount = 0
    let unmatchedCount = 0
    let emptyInputCount = 0

    for (let index = 0; index < rows.length; index += 1) {
      const rawRow = rows[index]
      const normalizedInput = resolveInputRow(rawRow)

      const hasAtLeastOneField = Object.values(normalizedInput).some(Boolean)

      if (!hasAtLeastOneField) {
        unmatchedCount += 1
        emptyInputCount += 1

        evaluationResults.push({
          rowNumber: index + 1,
          input: normalizedInput,
          matched: false,
          reason: 'empty input row',
          result: null
        })

        continue
      }

      const matchResult = await libs.matching.findBestCompanyMatch(normalizedInput)

      if (matchResult) {
        matchedCount += 1

        const agreement = calculateInputAgreement(normalizedInput, matchResult.company || {})

        evaluationResults.push({
          rowNumber: index + 1,
          input: normalizedInput,
          matched: true,
          result: {
            matchScore: matchResult.matchScore,
            confidence: matchResult.confidence,
            reasons: matchResult.reasons,
            agreement,
            companyId: matchResult.company?.id || null,
            companyName: matchResult.company?.companyName || null,
            domain: matchResult.company?.domain || null,
            website: matchResult.company?.website || null,
            phones: matchResult.company?.phones || [],
            facebook: matchResult.company?.socialLinks?.facebook || null
          }
        })
      } else {
        unmatchedCount += 1

        evaluationResults.push({
          rowNumber: index + 1,
          input: normalizedInput,
          matched: false,
          reason: 'no confident match found',
          result: null
        })
      }
    }

    const matchRate = rows.length
      ? Number(((matchedCount / rows.length) * 100).toFixed(2))
      : 0

    const summary = {
      totalRows: rows.length,
      matchedCount,
      unmatchedCount,
      emptyInputCount,
      nonEmptyInputCount: rows.length - emptyInputCount,
      matchRate,
      averageMatchScore: calculateAverageMatchScore(evaluationResults),
      confidenceBreakdown: buildConfidenceBreakdown(evaluationResults),
      agreementBreakdown: buildAgreementBreakdown(evaluationResults),
      unmatchedReasonBreakdown: buildUnmatchedReasonBreakdown(evaluationResults),
      fieldPresenceBreakdown: buildFieldPresenceBreakdown(evaluationResults),
      matchQualityBreakdown: buildMatchQualityBreakdown(evaluationResults)
    }

    const finalOutput = {
      summary,
      results: evaluationResults
    }

    libs.csv.writeJson(outputFile, finalOutput)

    console.log('Evaluation completed.')
    console.log(JSON.stringify(summary, null, 2))
    console.log(`Detailed results saved to: ${outputFile}`)
  } catch (error) {
    console.error('Evaluation script failed:', error.message)
    process.exit(1)
  }
}

main()