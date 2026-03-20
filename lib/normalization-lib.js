import { parsePhoneNumberFromString } from 'libphonenumber-js'

const sanitizeUrlInput = (url = '') => {
  if (!url || typeof url !== 'string') return ''

  return url
    .trim()
    .replace(/^https?:\/\/https?:?\/\//i, 'https://')
    .replace(/^https?:\/\/https\/\//i, 'https://')
    .replace(/^https\/\//i, 'https://')
}

const normalizeUrl = (url = '') => {
  if (!url || typeof url !== 'string') return null

  try {
    const sanitizedInput = sanitizeUrlInput(url)
    const normalizedInput = sanitizedInput.startsWith('http://') || sanitizedInput.startsWith('https://')
      ? sanitizedInput
      : `https://${sanitizedInput}`

    const parsedUrl = new URL(normalizedInput)

    return parsedUrl.origin.toLowerCase()
  } catch (_error) {
    return null
  }
}

const extractDomain = (url = '') => {
  if (!url || typeof url !== 'string') return null

  try {
    const sanitizedInput = sanitizeUrlInput(url)
    const normalizedInput = sanitizedInput.startsWith('http://') || sanitizedInput.startsWith('https://')
      ? sanitizedInput
      : `https://${sanitizedInput}`

    const parsedUrl = new URL(normalizedInput)

    return parsedUrl.hostname.replace(/^www\./i, '').toLowerCase()
  } catch (_error) {
    return null
  }
}

const normalizePhone = (rawPhone = '', defaultCountry = 'US') => {
  if (!rawPhone || typeof rawPhone !== 'string') return null

  try {
    const cleanedRawPhone = rawPhone
      .replace(/(?:ext|extension|x)\s*\d+$/i, '')
      .replace(/[;/|]+.*$/g, '')
      .trim()

    const parsedPhone = parsePhoneNumberFromString(cleanedRawPhone, defaultCountry)

    if (parsedPhone && parsedPhone.isValid()) {
      return parsedPhone.number
    }

    const fallbackPhone = cleanedRawPhone.replace(/[^\d+]/g, '').trim()
    const digitsOnly = fallbackPhone.replace(/[^\d]/g, '')

    if (digitsOnly.length < 7 || digitsOnly.length > 15) {
      return null
    }

    if (/^(?:0{7,}|1{7,}|2{7,}|3{7,}|4{7,}|5{7,}|6{7,}|7{7,}|8{7,}|9{7,})$/.test(digitsOnly)) {
      return null
    }

    return fallbackPhone || null
  } catch (_error) {
    const fallbackPhone = rawPhone
      .replace(/(?:ext|extension|x)\s*\d+$/i, '')
      .replace(/[;/|]+.*$/g, '')
      .replace(/[^\d+]/g, '')
      .trim()

    const digitsOnly = fallbackPhone.replace(/[^\d]/g, '')

    if (digitsOnly.length < 7 || digitsOnly.length > 15) {
      return null
    }

    if (/^(?:0{7,}|1{7,}|2{7,}|3{7,}|4{7,}|5{7,}|6{7,}|7{7,}|8{7,}|9{7,})$/.test(digitsOnly)) {
      return null
    }

    return fallbackPhone || null
  }
}

const normalizeName = (name = '') => {
  if (!name || typeof name !== 'string') return null

  const normalized = name
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\b(the|inc|llc|ltd|limited|corp|corporation|company|co|gmbh|srl|sa|bv|ag|plc)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  return normalized || null
}

const normalizeSocialUrl = (url = '') => {
  if (!url || typeof url !== 'string') return null

  try {
    const parsedUrl = new URL(url.startsWith('http') ? url : `https://${url}`)
    const hostname = parsedUrl.hostname.replace(/^www\./i, '').toLowerCase()
    const pathname = parsedUrl.pathname.replace(/\/+$/, '')
    const cleanPathname = pathname || ''

    return `https://${hostname}${cleanPathname}`.toLowerCase()
  } catch (_error) {
    return null
  }
}

const normalizeFacebookUrl = (url = '') => {
  const normalizedSocialUrl = normalizeSocialUrl(url)

  if (!normalizedSocialUrl) return null

  if (
    normalizedSocialUrl.includes('facebook.com/') ||
    normalizedSocialUrl.includes('fb.com/')
  ) {
    const normalizedFacebookUrl = normalizedSocialUrl
      .replace('https://fb.com/', 'https://facebook.com/')
      .replace('https://www.facebook.com/', 'https://facebook.com/')

    if (
      normalizedFacebookUrl.includes('/sharer') ||
      normalizedFacebookUrl.includes('/share') ||
      normalizedFacebookUrl.includes('/dialog/') ||
      normalizedFacebookUrl === 'https://facebook.com'
    ) {
      return null
    }

    return normalizedFacebookUrl
  }

  return null
}

export {
  normalizeUrl,
  extractDomain,
  normalizePhone,
  normalizeName,
  normalizeSocialUrl,
  normalizeFacebookUrl
}