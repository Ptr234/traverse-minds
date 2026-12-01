# Cyber Tracer Threat Watch sample pack

**Purpose.** Offer Cyber Tracer a small, useful public-threat-intelligence contribution that can be reviewed before any partner data-sharing is discussed. This is a proposal and sample, not a claim that any NGO or East African organisation is affected by the vulnerabilities listed.

## 1. What we would contribute

Traverse Minds can provide a normalized feed of public vulnerability signals from its Threat Watch work: CVEs listed in CISA's Known Exploited Vulnerabilities (KEV) catalog, with the catalog date, affected product, source link and—where available—public NVD context. Records would be deduplicated by CVE and carry provenance, confidence scope and handling labels. Cyber Tracer could use these as shared context for prioritisation and discussion.

## 2. Why this helps with a small footprint

The feed starts with information already published for public use. It requires no endpoint agent, network sensor, NGO log export or identifying information to produce a useful baseline. A partner can compare the affected products against its own inventory locally; no inventory needs to leave the organisation for this sample workflow.

KEV membership is a prioritisation signal: CISA says the vulnerability is known to be exploited. It does **not** show that a particular organisation uses the affected product, has an exposed instance, or has been compromised. The sample has no locally observed incidents and makes no regional prevalence claim.

## 3. How it is collected

1. Fetch CISA's public KEV catalog on a scheduled basis; retain its catalog release date and the retrieval timestamp.
2. Normalize catalog entries into the proposed schema, keeping the CVE ID, product, catalog-added date and source URL. Optionally enrich CVSS or descriptions from NVD, preserving NVD as a separate source.
3. Deduplicate on CVE ID, validate required fields, and label the source as public. Leave region and sector unattributed when the source does not establish them.
4. Publish the feed with provenance and a clear sample/production label. Add partner-provided signals only through a separately agreed, opt-in process with handling rules.

**Collection footprint:** public-feed retrieval and normalization only. No scanning, NGO telemetry, incident reporting, or attribution is part of this sample.

## Included files

- [`schema.json`](./schema.json): proposed JSON Schema for the sample file and its records.
- [`sample-records.json`](./sample-records.json): three illustrative records derived from public CISA/NVD material, marked as sample data.

## Sources

- [CISA Known Exploited Vulnerabilities catalog](https://www.cisa.gov/known-exploited-vulnerabilities-catalog) and [catalog feed](https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json).
- [CISA Log4j/Log4Shell catalog announcement](https://content.govdelivery.com/accounts/USDHSCISA/bulletins/30058f1).
- [CISA/FBI MOVEit advisory](https://www.cisa.gov/sites/default/files/2023-06/aa23-158a-stopransomware-cl0p-ransomware-gang-exploits-moveit-vulnerability_7.pdf).
- [CISA/FBI/partner Citrix Bleed advisory](https://www.cisa.gov/sites/default/files/2023-11/aa23-325a_lockbit_3.0_ransomware_affiliates_exploit_cve-2023-4966_citrix_bleed_vulnerability_0.pdf).
- [NVD entry for CVE-2024-3400](https://nvd.nist.gov/vuln/detail/CVE-2024-3400).

Sample facts checked against these public sources on 1 December 2026. The sample is illustrative, not a complete or live feed.
