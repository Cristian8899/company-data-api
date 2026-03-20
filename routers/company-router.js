import express from 'express'
import controllers from './controllers/index.js'
import middleware from '../middleware/index.js'

const router = express.Router()

router.post(
  '/match',
  middleware.validateCompanyMatchPayload,
  controllers.company.matchCompanyProfile
)

router.get('/health', controllers.company.companyRouterHealth)

export default router
