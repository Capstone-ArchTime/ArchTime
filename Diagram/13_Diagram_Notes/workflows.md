# Main business workflows (activity diagrams)

The business flows of the whole system, one lane per actor. They show who does what and where the flow branches, not
the processing inside the application. Each workflow starts with an actor's action, ends with a business outcome and
changes the state of at least one main entity (see state-machines.md). Owners are assigned in the Design Brief.

| ID | Workflow | Actors | Business outcome | Entity states |
|---|---|---|---|---|
| WF-01 | Onboard a repository | Owner, Git host | The repository's history is mined and its architecture is drawn | Project PENDING → ANALYZING → PARTIAL/COMPLETED; Mining job queued → running → completed |
| WF-02 | Analyse architecture evolution | Developer/Analyst, LLM provider | Changes between two snapshots are explained with evidence and a cited answer | Mining job (AI refinement) queued → completed |
| WF-03 | Organize a team | Organization owner, Maintainer, Invitee, SMTP | People and repository access are organized and invitees join | Invitation pending → accepted/declined/expired; Membership invited → active |
| WF-04 | Govern the architecture | Maintainer, Reviewer | The reviewed diagram, rules and decisions are recorded and approved | Approval pending → approved/rejected; ADR Proposed → Accepted → Deprecated |
| WF-05 | Onboard a newcomer with a learning path | Mentor (maintainer), Newcomer (member) | The newcomer finishes the path; the mentor sees the progress | Path draft → published |
| WF-06 | Operate the platform | System Administrator, LLM provider | AI models, mining jobs and accounts are kept healthy | Mining job running → cancelled; User Active ↔ Suspended |

## WF-01 Onboard a repository

![WF-01 Onboard a repository](../12_Activity_Diagrams/WF-01_Onboard_Repository.png)

Source: [WF-01_Onboard_Repository.drawio](../12_Activity_Diagrams/WF-01_Onboard_Repository.drawio)

## WF-02 Analyse architecture evolution

![WF-02 Analyse architecture evolution](../12_Activity_Diagrams/WF-02_Analyse_Evolution.png)

Source: [WF-02_Analyse_Evolution.drawio](../12_Activity_Diagrams/WF-02_Analyse_Evolution.drawio)

## WF-03 Organize a team

![WF-03 Organize a team](../12_Activity_Diagrams/WF-03_Organize_Team.png)

Source: [WF-03_Organize_Team.drawio](../12_Activity_Diagrams/WF-03_Organize_Team.drawio)

## WF-04 Govern the architecture

![WF-04 Govern the architecture](../12_Activity_Diagrams/WF-04_Govern_Architecture.png)

Source: [WF-04_Govern_Architecture.drawio](../12_Activity_Diagrams/WF-04_Govern_Architecture.drawio)

## WF-05 Onboard a newcomer with a learning path

![WF-05 Onboard a newcomer with a learning path](../12_Activity_Diagrams/WF-05_Learning_Path.png)

Source: [WF-05_Learning_Path.drawio](../12_Activity_Diagrams/WF-05_Learning_Path.drawio)

## WF-06 Operate the platform

![WF-06 Operate the platform](../12_Activity_Diagrams/WF-06_Operate_Platform.png)

Source: [WF-06_Operate_Platform.drawio](../12_Activity_Diagrams/WF-06_Operate_Platform.drawio)
