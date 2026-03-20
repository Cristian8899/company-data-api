import fs from 'fs'
import { parse } from 'csv-parse'

const readCsv = async (filePath) => {
  return new Promise((resolve, reject) => {
    const rows = []

    fs.createReadStream(filePath)
      .pipe(
        parse({
          columns: true,
          skip_empty_lines: true,
          trim: true
        })
      )
      .on('data', (row) => {
        rows.push(row)
      })
      .on('end', () => {
        resolve(rows)
      })
      .on('error', (error) => {
        reject(error)
      })
  })
}

const writeJson = (filePath, data) => {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8')
}

const readJson = (filePath) => {
  const fileContent = fs.readFileSync(filePath, 'utf8')
  return JSON.parse(fileContent)
}

const fileExists = (filePath) => {
  return fs.existsSync(filePath)
}

export {
  readCsv,
  writeJson,
  readJson,
  fileExists
}
