# Company Data API – SW ENGINEER

## Overview

This project implements an end-to-end system that extracts, processes, stores, and retrieves company data from a predefined list of websites.

The system consists of:

- A scalable web crawler that extracts company signals (phones, social links, addresses)
- A data processing pipeline that merges extracted data with company metadata
- An Elasticsearch-backed search system
- A matching API that returns the best company profile based on partial inputs

The goal was to maximize both:
- **data extraction quality**
- **matching accuracy**
while ensuring the system can process the full dataset within **10 minutes**

---

## Architecture

The system follows a pipeline architecture:


Input CSV (websites)
↓
Crawler (HTML + JSON-LD extraction)
↓
Extracted Data (JSON)
↓
Merge with company dataset
↓
Elasticsearch Index
↓
Matching API (search + scoring)
↓
Evaluation (match rate & quality)


---

## 1. Data Extraction

### Extraction Strategy

Data is extracted using multiple complementary techniques:

- **HTML parsing (Cheerio)**
- **Regex-based extraction** (phones, emails, addresses)
- **Structured data parsing** (JSON-LD / schema.org)
- **Link analysis** (social media detection)
- **Heuristic filtering** to reduce noise

### Extracted Datapoints

- Phone numbers
- Social media links (Facebook, LinkedIn, etc.)
- Addresses (heuristic + structured)
- Emails (bonus)
- Company names (meta + JSON-LD)

### Data Normalization

All extracted signals are normalized:
- Phones → E.164 format
- URLs → canonical form
- Names → lowercased, cleaned, suffixes removed

This significantly improves matching quality later.

---

## 2. Scaling Strategy

The crawler is designed to process ~1000 websites efficiently under the 10-minute constraint.

### Key Techniques

- **Controlled concurrency** (`p-limit`)
- **Batch processing** (100 websites per batch)
- **Per-site time budget**
- **Early stopping when enough signals are found**
- **Priority-based page discovery** (contact/about/location pages)
- **Per-domain rate limiting** (politeness & stability)
- **Retry logic with exponential backoff**

### Tradeoff

The system balances:
- speed vs. coverage
- breadth vs. depth per website

---

## 3. Crawl Results

Final crawl performance:


Total websites: 997
Crawled websites: 551
Coverage: 55.27%

Fill Rates:

Phones: 43.73%

Social links: 29.79%

Addresses: 25.28%

Performance:

Total time: ~4.6 minutes

Websites/sec: ~3.6


### Observations

- A significant portion of input domains were invalid (`dns_error`, `not_found`)
- The crawler prioritizes valid signal extraction over exhaustive crawling
- Early stopping improves efficiency without heavily impacting quality

---

## 4. Data Modeling

Each company profile contains:

- Domain
- Website
- Company name(s)
- Normalized name variants
- Phones
- Social links
- Addresses
- Signal sources (traceability)

Merging combines:
- scraped data
- provided company dataset

This results in a structured, queryable company profile.

---

## 5. Search & Matching

### Search Layer (Elasticsearch)

The system uses a multi-field search strategy:

- Exact matches (domain, phone, Facebook)
- Fuzzy matching (company names)
- Boosted queries for stronger signals

### Matching Algorithm

Each candidate is scored based on:

#### Positive Signals
- Exact domain match
- Exact phone match
- Exact Facebook match
- Exact / partial name match
- Token overlap similarity
- Multi-signal reinforcement

#### Penalties
- Domain mismatch
- Phone mismatch
- Weak name similarity

#### Additional Signals
- Elasticsearch relevance score (boosted)

---

## 6. Matching Results

Evaluation performed on `API-input-sample.csv`:


Total inputs: 32
Matched: 26
Match rate: 81.25%

Confidence:

High: 11

Medium: 12

Low: 3

Agreement:

Strong: 24

Moderate: 2

Weak: 0


### Interpretation

- Most matches are supported by **multiple strong signals**
- The system performs well even with incomplete input data
- Low number of weak matches indicates good scoring stability

---

## 7. Accuracy Measurement (Bonus)

Match quality is evaluated using:

- **Match score thresholds**
- **Confidence levels (high / medium / low)**
- **Signal agreement strength**

This provides a proxy for match accuracy without labeled ground truth.

---

## 8. Tradeoffs & Design Decisions

### Key Tradeoffs

- **Speed vs Coverage**
  - Limited per-site time budget ensures scalability
  - Some deeper pages may be skipped

- **Heuristics vs Complexity**
  - Rule-based extraction is fast and practical
  - ML-based extraction could improve accuracy

- **Strict vs Flexible Matching**
  - Strong penalties reduce false positives
  - Some true matches may be missed

---

## 9. Possible Improvements

- Use ML/NLP for entity resolution
- Improve address parsing with geocoding
- Add deduplication / clustering of companies
- Introduce caching for repeated domains
- Add unit/integration tests
- Improve crawling depth adaptively
- Use headless browser for JS-heavy sites

---
## 10. How to Run

### 1. Install dependencies


npm install


### 2. Start Elasticsearch (Docker Compose)

Make sure you have Docker installed, then run:


docker compose up


Wait ~20–30 seconds for Elasticsearch to start, then verify:


curl http://localhost:9200


### 3. Crawl websites


npm run crawl


### 4. Merge company data


npm run merge



### 5. Index data


npm run index


### 6. Evaluate matching


npm run evaluate

---

## Conclusion

This solution demonstrates an end-to-end approach to:

- large-scale data extraction
- data normalization and modeling
- search-based retrieval
- multi-signal matching

The system achieves:
- **~55% crawl coverage**
- **~81% match rate**
- **< 5 minutes processing time**

while maintaining a balance between scalability, accuracy, and engineering simplicity.