import express from 'express'
import dotenv from 'dotenv'
import routers from './routers/index.js'

dotenv.config()

const initApp = async () => {
  const app = express()

  app.disable('x-powered-by')

  if (process.env.MODE === 'DEV') {
    app.use((req, _res, next) => {
      console.log(`${req.method} ${req.url}`)
      next()
    })
  }

  app.use(express.json({ limit: '10mb' }))
  app.use(express.urlencoded({ extended: true }))

  app.get('/health', (_req, res) => {
    res.status(200).json({
      success: true,
      message: 'Company Data API is running'
    })
  })

  app.use('/api', routers)

  app.use((_req, res) => {
    res.status(404).json({
      success: false,
      message: 'Route not found'
    })
  })

  app.use((err, _req, res, _next) => {
    console.error(err)

    res.status(err.status || 500).json({
      success: false,
      message: err.message || 'Internal server error'
    })
  })

  return app
}

export default initApp
