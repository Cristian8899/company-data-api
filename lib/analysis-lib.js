const calculateCoverage = (results = []) => {
  const total = results.length
  const crawled = results.filter((item) => item?.crawled).length

  return {
    totalWebsites: total,
    crawledWebsites: crawled,
    coverageRate: total ? Number(((crawled / total) * 100).toFixed(2)) : 0
  }
}

const calculateFillRates = (results = []) => {
  const total = results.length

  const withPhones = results.filter((item) => (item?.phones || []).length > 0).length
  const withSocialLinks = results.filter(
    (item) => Object.keys(item?.socialLinks || {}).length > 0
  ).length
  const withAddresses = results.filter((item) => (item?.addresses || []).length > 0).length

  return {
    totalWebsites: total,
    websitesWithPhones: withPhones,
    websitesWithSocialLinks: withSocialLinks,
    websitesWithAddresses: withAddresses,
    phoneFillRate: total ? Number(((withPhones / total) * 100).toFixed(2)) : 0,
    socialFillRate: total ? Number(((withSocialLinks / total) * 100).toFixed(2)) : 0,
    addressFillRate: total ? Number(((withAddresses / total) * 100).toFixed(2)) : 0
  }
}

const calculateDatapointTotals = (results = []) => {
  const totalPhones = results.reduce((sum, item) => sum + (item?.phones || []).length, 0)

  const totalAddresses = results.reduce(
    (sum, item) => sum + (item?.addresses || []).length,
    0
  )

  const totalSocialLinks = results.reduce(
    (sum, item) => sum + Object.keys(item?.socialLinks || {}).length,
    0
  )

  const totalEmails = results.reduce((sum, item) => sum + (item?.emails || []).length, 0)

  const totalCompanyNames = results.reduce(
    (sum, item) => sum + (item?.companyNames || []).length,
    0
  )

  return {
    totalPhones,
    totalAddresses,
    totalSocialLinks,
    totalEmails,
    totalCompanyNames
  }
}

const calculatePageStats = (results = []) => {
  const totalWebsites = results.length
  const crawledWebsites = results.filter((item) => item?.crawled).length

  const totalPagesVisited = results.reduce((sum, item) => {
    return sum + (item?.pagesVisited || []).length
  }, 0)

  return {
    totalPagesVisited,
    averagePagesPerWebsite: totalWebsites
      ? Number((totalPagesVisited / totalWebsites).toFixed(2))
      : 0,
    averagePagesPerCrawledWebsite: crawledWebsites
      ? Number((totalPagesVisited / crawledWebsites).toFixed(2))
      : 0
  }
}

const calculateFetchStats = (results = []) => {
  const totals = results.reduce((accumulator, item) => {
    const crawlMetadata = item?.crawlMetadata || {}
    const failureReasons = crawlMetadata.failureReasons || {}

    accumulator.totalFetchAttempts += Number(crawlMetadata.totalFetchAttempts || 0)
    accumulator.successfulFetches += Number(crawlMetadata.successfulFetches || 0)
    accumulator.failedFetches += Number(crawlMetadata.failedFetches || 0)
    accumulator.retriedFetches += Number(crawlMetadata.retriedFetches || 0)

    for (const [reason, count] of Object.entries(failureReasons)) {
      accumulator.failureReasons[reason] = (accumulator.failureReasons[reason] || 0) + Number(count || 0)
    }

    return accumulator
  }, {
    totalFetchAttempts: 0,
    successfulFetches: 0,
    failedFetches: 0,
    retriedFetches: 0,
    failureReasons: {}
  })

  return {
    totalFetchAttempts: totals.totalFetchAttempts,
    successfulFetches: totals.successfulFetches,
    failedFetches: totals.failedFetches,
    retriedFetches: totals.retriedFetches,
    averageFetchAttemptsPerWebsite: results.length
      ? Number((totals.totalFetchAttempts / results.length).toFixed(2))
      : 0,
    averageFetchAttemptsPerSuccessfulWebsite: totals.successfulFetches
      ? Number((totals.totalFetchAttempts / totals.successfulFetches).toFixed(2))
      : 0,
    failureReasons: totals.failureReasons
  }
}

const calculateTimingStats = (results = []) => {
  const totalWebsites = results.length

  const totalCrawlDurationMs = results.reduce((sum, item) => {
    return sum + Number(item?.crawlMetadata?.crawlDurationMs || 0)
  }, 0)

  const timedWebsites = results.filter((item) => {
    return Number(item?.crawlMetadata?.crawlDurationMs || 0) > 0
  }).length

  const stoppedEarlyCount = results.filter((item) => {
    return Boolean(item?.crawlMetadata?.stoppedEarly)
  }).length

  const timeBudgetExceededCount = results.filter((item) => {
    return Boolean(item?.crawlMetadata?.timeBudgetExceeded)
  }).length

  const stopReasonBreakdown = results.reduce((accumulator, item) => {
    const stopReason = item?.crawlMetadata?.stopReason

    if (!stopReason) {
      return accumulator
    }

    accumulator[stopReason] = (accumulator[stopReason] || 0) + 1
    return accumulator
  }, {})

  return {
    totalCrawlDurationMs,
    timedWebsites,
    averageCrawlDurationPerWebsiteMs: totalWebsites
      ? Number((totalCrawlDurationMs / totalWebsites).toFixed(2))
      : 0,
    averageCrawlDurationPerTimedWebsiteMs: timedWebsites
      ? Number((totalCrawlDurationMs / timedWebsites).toFixed(2))
      : 0,
    stoppedEarlyCount,
    timeBudgetExceededCount,
    stopReasonBreakdown
  }
}

const buildCrawlAnalysis = (results = []) => {
  const coverage = calculateCoverage(results)
  const fillRates = calculateFillRates(results)
  const totals = calculateDatapointTotals(results)
  const pageStats = calculatePageStats(results)
  const fetchStats = calculateFetchStats(results)
  const timingStats = calculateTimingStats(results)

  return {
    coverage,
    fillRates,
    totals,
    pageStats,
    fetchStats,
    timingStats
  }
}

export {
  calculateCoverage,
  calculateFillRates,
  calculateDatapointTotals,
  calculatePageStats,
  calculateFetchStats,
  calculateTimingStats,
  buildCrawlAnalysis
}