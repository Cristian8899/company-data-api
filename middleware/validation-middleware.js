const normalizeOptionalString = (value) => {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') return null

  const trimmedValue = value.trim()
  return trimmedValue.length ? trimmedValue : null
}

const validateCompanyMatchPayload = (req, res, next) => {
  try {
    const normalizedBody = {
      name: normalizeOptionalString(req.body?.name),
      website: normalizeOptionalString(req.body?.website),
      phone: normalizeOptionalString(req.body?.phone),
      facebook_profile: normalizeOptionalString(req.body?.facebook_profile)
    }

    const hasAtLeastOneField = Object.values(normalizedBody).some(Boolean)

    if (!hasAtLeastOneField) {
      return res.status(400).json({
        success: false,
        message:
          'Invalid request body. Provide at least one of: name, website, phone, facebook_profile.'
      })
    }

    req.body = normalizedBody
    return next()
  } catch (error) {
    return next(error)
  }
}

export {
  validateCompanyMatchPayload
}
