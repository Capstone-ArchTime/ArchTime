# Logical ERD

The entities ArchTime stores and how they relate. Each entity is one MongoDB collection (model files in
`BE/src/infrastructure/database/models/`); references are ObjectId strings. `BE/scripts/db-init.ts` creates every
collection and index listed here. Only identifying and key attributes are shown; the model files hold the full schema.

![Logical ERD](../04_ERD/4_ERD.png)

Source: [4_ERD.drawio](../04_ERD/4_ERD.drawio) (page 1 is the whole model; pages 2-4 split it by area):

- [a. Accounts and organizations](../04_ERD/4_ERD_a_Accounts_and_Organizations.png)
- [b. Repository history and architecture](../04_ERD/4_ERD_b_Repository_History_and_Architecture.png)
- [c. Governance, learning and AI](../04_ERD/4_ERD_c_Governance_Learning_and_AI.png)

Two collections are technical and stand alone: `systemsettings` (one document: pipeline limits and API keys) and
`ratelimits` (one counter per rate-limit key for the authentication limits; MongoDB removes each soon after its window ends).
