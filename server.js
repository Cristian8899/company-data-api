import dotenv from 'dotenv'
import http from 'http'
import initApp from './app.js'

dotenv.config()

const PORT = Number(process.env.PORT || 3000)

initApp()
  .then((app) => {
    const httpServer = http.createServer(app)

    httpServer.listen(PORT, () => {
      console.log(`Company Data API started on port ${PORT}`)
    })
  })
  .catch((err) => {
    console.error('Failed to start server:', err)
    process.exit(1)
  })
