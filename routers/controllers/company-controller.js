import libs from '../../lib/index.js'

const companyRouterHealth = async (_req, res, next) => {
  try {
    return res.status(200).json({
      success: true,
      message: 'Company router is working'
    })
  } catch (error) {
    next(error)
  }
}

const matchCompanyProfile = async (req, res, next) => {
  try {
    const { name, website, phone, facebook_profile } = req.body

    const result = await libs.matching.findBestCompanyMatch({
      name,
      website,
      phone,
      facebook_profile
    })

    if (!result) {
      return res.status(404).json({
        success: false,
        message: 'No matching company profile found.',
        input: {
          name: name || null,
          website: website || null,
          phone: phone || null,
          facebook_profile: facebook_profile || null
        },
        data: null
      })
    }

    return res.status(200).json({
      success: true,
      message: 'Best matching company profile found.',
      input: {
        name: name || null,
        website: website || null,
        phone: phone || null,
        facebook_profile: facebook_profile || null
      },
      data: {
        matchScore: result.matchScore,
        confidence: result.confidence,
        reasons: result.reasons,
        company: result.company
      }
    })
  } catch (error) {
    next(error)
  }
}

export {
  companyRouterHealth,
  matchCompanyProfile
}
