import {
  extractDomain,
  normalizeName,
  normalizePhone,
  normalizeFacebookUrl
} from './normalization-lib.js'
import { searchCompanyCandidates } from './elasticsearch-lib.js'

const MIN_MATCH_SCORE = 50
const MIN_HIGH_CONFIDENCE_SCORE = 100
const MIN_MEDIUM_CONFIDENCE_SCORE = 60
const MIN_TOP_SCORE_GAP = 10

const getNameTokens = (value = '') => {
  if (!value || typeof value !== 'string') return []

  return [...new Set(
    value
      .split(/\s+/)
      .map((token) => token.trim())
      .filter((token) => token.length >= 2)
  )]
}

const calculateTokenOverlapScore = (left = '', right = '') => {
  const leftTokens = getNameTokens(left)
  const rightTokens = getNameTokens(right)

  if (!leftTokens.length || !rightTokens.length) {
    return 0
  }

  const rightTokenSet = new Set(rightTokens)
  const sharedCount = leftTokens.filter((token) => rightTokenSet.has(token)).length
  const maxTokenCount = Math.max(leftTokens.length, rightTokens.length)

  if (!maxTokenCount) {
    return 0
  }

  return sharedCount / maxTokenCount
}

const calculateBestAliasOverlapScore = (inputName = '', aliases = []) => {
  if (!inputName || !Array.isArray(aliases) || !aliases.length) {
    return 0
  }

  return aliases.reduce((bestScore, alias) => {
    return Math.max(bestScore, calculateTokenOverlapScore(inputName, alias))
  }, 0)
}

const buildCompanySearchQuery = (input = {}) => {
  const shouldClauses = []

  const domain = extractDomain(input.website || '')
  const normalizedPhone = normalizePhone(input.phone || '')
  const normalizedFacebook = normalizeFacebookUrl(input.facebook_profile || '')
  const normalizedName = normalizeName(input.name || '')

  if (domain) {
    shouldClauses.push({
      term: {
        domain: {
          value: domain,
          boost: 10
        }
      }
    })

    shouldClauses.push({
      term: {
        website: {
          value: `https://${domain}`,
          boost: 8
        }
      }
    })

    shouldClauses.push({
      term: {
        website: {
          value: `https://www.${domain}`,
          boost: 7
        }
      }
    })
  }

  if (normalizedPhone) {
    shouldClauses.push({
      term: {
        phones: {
          value: normalizedPhone,
          boost: 9
        }
      }
    })
  }

  if (normalizedFacebook) {
    shouldClauses.push({
      term: {
        'socialLinks.facebook': {
          value: normalizedFacebook,
          boost: 8
        }
      }
    })
  }

  if (normalizedName) {
    shouldClauses.push({
      term: {
        'normalizedCompanyName.keyword': {
          value: normalizedName,
          boost: 7
        }
      }
    })

    shouldClauses.push({
      term: {
        'normalizedAllAvailableNames.keyword': {
          value: normalizedName,
          boost: 6
        }
      }
    })

    shouldClauses.push({
      match: {
        normalizedCompanyName: {
          query: normalizedName,
          fuzziness: 'AUTO',
          boost: 4
        }
      }
    })

    shouldClauses.push({
      match: {
        normalizedAllAvailableNames: {
          query: normalizedName,
          fuzziness: 'AUTO',
          boost: 3
        }
      }
    })

    shouldClauses.push({
      match_phrase: {
        normalizedCompanyName: {
          query: normalizedName,
          boost: 5
        }
      }
    })

    shouldClauses.push({
      match_phrase: {
        normalizedAllAvailableNames: {
          query: normalizedName,
          boost: 4
        }
      }
    })
  }

  if (shouldClauses.length === 0) {
    return null
  }

  return {
    bool: {
      should: shouldClauses,
      minimum_should_match: 1
    }
  }
}

const scoreCandidate = (input = {}, candidate = {}) => {
  let score = 0
  const reasons = []
  const penalties = []

  const inputDomain = extractDomain(input.website || '')
  const candidateDomain = candidate.domain || null

  const inputPhone = normalizePhone(input.phone || '')
  const candidatePhones = candidate.phones || []

  const inputFacebook = normalizeFacebookUrl(input.facebook_profile || '')
  const candidateFacebook = candidate.socialLinks?.facebook || null

  const inputName = normalizeName(input.name || '')
  const candidateNormalizedName = candidate.normalizedCompanyName || null
  const candidateNormalizedAllNames = candidate.normalizedAllAvailableNames || []

  let exactDomainMatched = false
  let exactPhoneMatched = false
  let exactFacebookMatched = false
  let exactNameMatched = false
  let exactAliasMatched = false
  let partialNameMatched = false
  let partialAliasMatched = false

  if (inputDomain && candidateDomain && inputDomain === candidateDomain) {
    score += 60
    reasons.push('exact domain match')
    exactDomainMatched = true
  }

  if (inputPhone && candidatePhones.includes(inputPhone)) {
    score += 50
    reasons.push('exact phone match')
    exactPhoneMatched = true
  }

  if (inputFacebook && candidateFacebook && inputFacebook === candidateFacebook) {
    score += 40
    reasons.push('exact facebook match')
    exactFacebookMatched = true
  }

  if (inputName && candidateNormalizedName && inputName === candidateNormalizedName) {
    score += 35
    reasons.push('exact normalized company name match')
    exactNameMatched = true
  }

  if (
    inputName &&
    Array.isArray(candidateNormalizedAllNames) &&
    candidateNormalizedAllNames.includes(inputName)
  ) {
    score += 30
    reasons.push('exact alias name match')
    exactAliasMatched = true
  }

  if (
    inputName &&
    candidateNormalizedName &&
    inputName !== candidateNormalizedName &&
    (
      candidateNormalizedName.includes(inputName) ||
      inputName.includes(candidateNormalizedName)
    )
  ) {
    score += 20
    reasons.push('partial normalized company name match')
    partialNameMatched = true
  }

  if (
    inputName &&
    Array.isArray(candidateNormalizedAllNames) &&
    candidateNormalizedAllNames.some(
      (name) => name.includes(inputName) || inputName.includes(name)
    )
  ) {
    score += 15
    reasons.push('partial alias name match')
    partialAliasMatched = true
  }

  const tokenOverlapScore = inputName && candidateNormalizedName
    ? calculateTokenOverlapScore(inputName, candidateNormalizedName)
    : 0

  if (inputName && candidateNormalizedName) {
    if (tokenOverlapScore >= 0.9 && !exactNameMatched) {
      score += 25
      reasons.push('strong token overlap name match')
    } else if (tokenOverlapScore >= 0.6) {
      score += 15
      reasons.push('medium token overlap name match')
    } else if (tokenOverlapScore >= 0.4) {
      score += 8
      reasons.push('light token overlap name match')
    }
  }

  const bestAliasOverlapScore = calculateBestAliasOverlapScore(
    inputName,
    candidateNormalizedAllNames
  )

  if (inputName && Array.isArray(candidateNormalizedAllNames) && candidateNormalizedAllNames.length > 0) {
    if (bestAliasOverlapScore >= 0.9 && !exactAliasMatched) {
      score += 20
      reasons.push('strong token overlap alias match')
    } else if (bestAliasOverlapScore >= 0.6) {
      score += 12
      reasons.push('medium token overlap alias match')
    }
  }

  const exactSignalCount = [
    exactDomainMatched,
    exactPhoneMatched,
    exactFacebookMatched,
    exactNameMatched,
    exactAliasMatched
  ].filter(Boolean).length

  const strongSignalCount = [
    exactDomainMatched,
    exactPhoneMatched,
    exactFacebookMatched,
    exactNameMatched,
    exactAliasMatched,
    tokenOverlapScore >= 0.9,
    bestAliasOverlapScore >= 0.9
  ].filter(Boolean).length

  const matchedSignals = [
    exactDomainMatched,
    exactPhoneMatched,
    exactFacebookMatched,
    exactNameMatched,
    exactAliasMatched,
    partialNameMatched,
    partialAliasMatched,
    tokenOverlapScore >= 0.4,
    bestAliasOverlapScore >= 0.6
  ].filter(Boolean).length

  if (matchedSignals >= 2) {
    score += 20
    reasons.push('multi-signal boost')
  }

  if (exactSignalCount >= 2) {
    score += 15
    reasons.push('multiple exact signals boost')
  }

  if (strongSignalCount >= 3) {
    score += 10
    reasons.push('strong corroboration boost')
  }

  if (
    exactDomainMatched &&
    (exactPhoneMatched || exactFacebookMatched || exactNameMatched || exactAliasMatched)
  ) {
    score += 20
    reasons.push('domain corroborated by secondary signal')
  }

  if (
    exactPhoneMatched &&
    (exactNameMatched || exactAliasMatched || exactFacebookMatched)
  ) {
    score += 15
    reasons.push('phone corroborated by secondary signal')
  }

  if (
    exactFacebookMatched &&
    (exactNameMatched || exactAliasMatched || exactDomainMatched)
  ) {
    score += 10
    reasons.push('facebook corroborated by secondary signal')
  }

  if (inputDomain && candidateDomain && inputDomain !== candidateDomain) {
    score -= 20
    penalties.push('domain mismatch penalty')
  }

  if (
    inputPhone &&
    Array.isArray(candidatePhones) &&
    candidatePhones.length > 0 &&
    !candidatePhones.includes(inputPhone)
  ) {
    score -= 15
    penalties.push('phone mismatch penalty')
  }

  if (
    inputFacebook &&
    candidateFacebook &&
    inputFacebook !== candidateFacebook
  ) {
    score -= 15
    penalties.push('facebook mismatch penalty')
  }

  if (
    inputName &&
    candidateNormalizedName &&
    !exactNameMatched &&
    !exactAliasMatched &&
    !candidateNormalizedName.includes(inputName) &&
    !inputName.includes(candidateNormalizedName)
  ) {
    if (tokenOverlapScore < 0.3 && bestAliasOverlapScore < 0.3) {
      score -= 10
      penalties.push('name mismatch penalty')
    }
  }

  if (
    inputName &&
    candidateNormalizedName &&
    getNameTokens(inputName).length >= 2 &&
    tokenOverlapScore > 0 &&
    tokenOverlapScore < 0.34 &&
    !exactDomainMatched &&
    !exactPhoneMatched
  ) {
    score -= 10
    penalties.push('weak name-only similarity penalty')
  }

  if (
    inputName &&
    !inputDomain &&
    !inputPhone &&
    !inputFacebook &&
    !exactNameMatched &&
    !exactAliasMatched &&
    tokenOverlapScore < 0.6 &&
    bestAliasOverlapScore < 0.6
  ) {
    score -= 10
    penalties.push('low-confidence name-only input penalty')
  }

  if (candidate.elasticScore) {
    score += Math.min(candidate.elasticScore, 15)
    reasons.push('elasticsearch relevance boost')
  }

  score = Math.max(0, score)

  return {
    score: Number(score.toFixed(2)),
    reasons,
    penalties,
    exactSignalCount,
    hasStrongExactSignal: exactDomainMatched || exactPhoneMatched,
    hasAnyExactSignal: exactSignalCount >= 1
  }
}

const getConfidenceLevel = (score = 0, meta = {}) => {
  if (
    score >= MIN_HIGH_CONFIDENCE_SCORE &&
    meta.exactSignalCount >= 2
  ) {
    return 'high'
  }

  if (
    score >= MIN_MEDIUM_CONFIDENCE_SCORE &&
    (meta.hasStrongExactSignal || meta.exactSignalCount >= 1)
  ) {
    return 'medium'
  }

  return 'low'
}

const findBestCompanyMatch = async (input = {}) => {
  const query = buildCompanySearchQuery(input)

  if (!query) {
    return null
  }

  const candidates = await searchCompanyCandidates({
    query,
    size: 20
  })

  if (!candidates.length) {
    return null
  }

  const scoredCandidates = candidates
    .map((candidate) => {
      const candidateScore = scoreCandidate(input, candidate)

      return {
        company: candidate,
        matchScore: candidateScore.score,
        reasons: [...candidateScore.reasons, ...candidateScore.penalties],
        exactSignalCount: candidateScore.exactSignalCount,
        hasStrongExactSignal: candidateScore.hasStrongExactSignal,
        hasAnyExactSignal: candidateScore.hasAnyExactSignal
      }
    })
    .sort((left, right) => right.matchScore - left.matchScore)

  const bestMatch = scoredCandidates[0]
  const secondBestMatch = scoredCandidates[1] || null
  const topScoreGap = secondBestMatch
    ? bestMatch.matchScore - secondBestMatch.matchScore
    : bestMatch.matchScore

  if (bestMatch.matchScore < MIN_MATCH_SCORE) {
    return null
  }

  if (
    secondBestMatch &&
    topScoreGap < MIN_TOP_SCORE_GAP &&
    !bestMatch.hasStrongExactSignal &&
    !(bestMatch.hasAnyExactSignal && bestMatch.matchScore >= MIN_HIGH_CONFIDENCE_SCORE)
  ) {
    return null
  }

  return {
    matchScore: bestMatch.matchScore,
    confidence: getConfidenceLevel(bestMatch.matchScore, {
      exactSignalCount: bestMatch.exactSignalCount,
      hasStrongExactSignal: bestMatch.hasStrongExactSignal
    }),
    reasons: [...new Set(bestMatch.reasons)],
    company: bestMatch.company
  }
}

export {
  buildCompanySearchQuery,
  scoreCandidate,
  findBestCompanyMatch,
  getConfidenceLevel
}