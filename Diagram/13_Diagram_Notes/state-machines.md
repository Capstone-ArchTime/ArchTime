# State machines

One diagram per main entity with a lifecycle, drawn from the code that changes its state. Each transition names what
triggers it. Where the code and the enum disagree, a note says so.

## Project (workspace)

Status in `ProjectModel.status`; changed by `RegisterProjectUseCase` and `MiningService` (`run`, `settleProjectStatus`).

```mermaid
stateDiagram-v2
  [*] --> PENDING : owner registers a repository
  PENDING --> ANALYZING : a mine job starts
  PARTIAL --> ANALYZING : mining continues
  COMPLETED --> ANALYZING : new commits are mined after a scan
  FAILED --> ANALYZING : mining is retried
  ANALYZING --> PARTIAL : job ends, some scanned commits mined
  ANALYZING --> COMPLETED : job ends, every scanned commit mined
  ANALYZING --> FAILED : job fails with nothing mined
  ANALYZING --> PENDING : job cancelled or interrupted with nothing mined
  PENDING --> [*] : owner deletes the workspace
  PARTIAL --> [*] : owner deletes the workspace
  COMPLETED --> [*] : owner deletes the workspace
  FAILED --> [*] : owner deletes the workspace
  note right of PENDING
    The enum also declares CLONING, but no code sets it:
    cloning happens inside a job while the project is ANALYZING.
  end note
```

## Mining job

Status in `MiningJobModel.status`, for scan, mine and AI refinement (`abstract`) jobs; changed by `MiningService` and
`ArchitectureJob`.

```mermaid
stateDiagram-v2
  [*] --> queued : scan, mine or AI refinement requested
  queued --> running : the worker picks it up
  queued --> cancelled : cancelled before it starts
  running --> completed : all work done
  running --> failed : error (the access token is redacted from the message)
  running --> cancelled : cancelled, stops at the next batch boundary
  queued --> failed : server restarted
  running --> failed : server restarted
  completed --> [*]
  failed --> [*]
  cancelled --> [*]
```

## Project invitation

Status in `ProjectInvitationModel.status`; changed by `ProjectInvitationUseCases`. The token is valid for seven days.

```mermaid
stateDiagram-v2
  [*] --> pending : maintainer invites by e-mail (link sent)
  pending --> accepted : invitee accepts before the expiry date
  pending --> declined : invitee declines
  pending --> expired : invitee opens the link after the expiry date
  pending --> [*] : maintainer revokes it (deleted)
  accepted --> [*]
  declined --> [*]
  expired --> [*]
```

## Project membership

Status in `ProjectMemberModel.status`; changed by `InviteProjectMemberUseCase` and `ProjectInvitationUseCases`.

```mermaid
stateDiagram-v2
  [*] --> invited : invited by an e-mail with no membership yet
  [*] --> active : workspace registered (owner) or existing account added
  invited --> active : invitation accepted
  active --> [*] : removed by a maintainer, or the person leaves the organization
  invited --> [*] : removed by a maintainer
```

## Approval request

Status in `ApprovalRequestModel.status`; changed by `ApprovalQueueUseCases`. Creating needs write access to the workspace;
approving and rejecting need admin access (owner, maintainer, organization owner).

```mermaid
stateDiagram-v2
  [*] --> pending : maintainer submits a request
  pending --> approved : reviewer approves, with a note
  pending --> rejected : reviewer rejects, with a note
  approved --> [*]
  rejected --> [*]
```

## Onboarding path

Status in `OnboardingPathModel.status`; changed by `OnboardingPathUseCases`. Learners only see published paths.

```mermaid
stateDiagram-v2
  [*] --> draft : mentor composes a path
  draft --> published : mentor publishes it (at least one step)
  published --> draft : mentor takes it back to draft
  draft --> [*] : mentor deletes it
  published --> [*] : mentor deletes it (assignments go too)
  note right of published
    Only a published path can be given to members.
  end note
```

## Architecture decision record (ADR)

Status of each decision in `WorkspaceModel.decisions[]`; changed by `ProjectDecisionUseCases` and
`SaveProjectWorkspaceUseCase`. Every change is appended to the decision's `statusHistory`.

```mermaid
stateDiagram-v2
  [*] --> Proposed : maintainer records a decision (default)
  [*] --> Accepted : recorded as already accepted
  Proposed --> Accepted : the team adopts it
  Accepted --> Deprecated : superseded or abandoned
  Proposed --> Deprecated : dropped before adoption
  Deprecated --> [*]
  note right of Accepted
    The code accepts any change between the three statuses;
    the arrows show the intended lifecycle.
  end note
```

## User account

Status in `UserModel.status` and `UserModel.isVerified`; changed by `RegisterUseCase`, `VerifyEmailUseCase`,
`GitHubLoginUseCase`, `InviteUserUseCase`, `SuspendUserUseCase` and `ReactivateUserUseCase`.

```mermaid
stateDiagram-v2
  [*] --> Unverified : registers with e-mail and password (OTP sent)
  [*] --> Active : first GitHub sign-in, or invited by an administrator
  Unverified --> Active : enters the e-mailed code
  Active --> Suspended : administrator suspends (sessions end)
  Suspended --> Active : administrator reactivates
```
