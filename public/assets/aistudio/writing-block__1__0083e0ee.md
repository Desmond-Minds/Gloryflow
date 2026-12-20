## 4.7 HOT-STANDBY STT PROVIDERS: PRE-WARMED VOICE DETECTION AGENTS AND INSTANT AUTOMATIC FAILOVER

### Core Requirement: Active Transcription + Pre-Warmed Standby Agents

The application must implement a **Hot-Standby Speech-to-Text Architecture** to ensure uninterrupted sermon transcription during long church services.

The objective is to prevent transcription gaps when the active speech recognition provider suddenly disconnects, crashes, reaches a session limit, experiences a network failure, or becomes temporarily unavailable.

The system must not rely on a cold-start failover process in which the backup provider only begins initializing after the primary provider has already failed.

Instead, maintain multiple transcription agents in a pre-warmed standby state.

**Only one provider should actively transcribe the live audio at any given time by default. However, one or more backup providers must already be initialized, authenticated, connected where supported, and ready to take over immediately.**

### 4.7.1 Active Agent and Hot-Standby Agent Architecture

Implement the following provider states:

**1. Active Transcription Agent**
- Currently receiving the live audio stream.
- Actively transcribing the pastor's speech.
- Sending finalized transcript segments to Agent 1.
- Maintaining timestamps and session continuity.
- Monitored continuously for connection health, latency, and transcription progress.

**2. Hot-Standby Agent**
- Already initialized and authenticated.
- Provider connection established where supported.
- Required streaming session or resources already prepared.
- Audio input pipeline initialized.
- Configuration, vocabulary hints, and session context loaded.
- Ready to begin transcription immediately when promoted to active status.
- Not continuously performing full transcription under normal operation.

**3. Warm Backup Agent**
- Initialized and authenticated.
- Provider resources prepared.
- Connection established or kept warm where permitted.
- Waiting for activation.
- Can be promoted without restarting the entire provider initialization process.

**4. Cold Backup Provider**
- Available but not initialized.
- Used only when all hot or warm providers fail or become unavailable.

The application must distinguish these states clearly in its provider manager.

Do not label a provider as Hot Standby if it still requires a lengthy model initialization, authentication process, connection establishment, or session creation before it can accept audio.

### 4.7.2 Pre-Warming and Background Readiness

Whenever the active provider begins a live transcription session, the provider manager must automatically prepare the selected standby providers in the background.

The pre-warming process should:

- Initialize the provider adapter.
- Validate API credentials.
- Establish connections where supported.
- Prepare streaming sessions where supported.
- Load the provider's transcription configuration.
- Apply Nigerian English and church vocabulary settings.
- Prepare audio encoding and chunk delivery.
- Synchronize the service session ID.
- Synchronize the transcript timeline.
- Load the most recent transcript context.
- Prepare the rolling audio buffer.
- Validate provider readiness.
- Maintain standby health monitoring.

The pre-warming process must never block the active transcription agent or the main application UI.

If a provider does not support persistent standby connections, implement the closest practical alternative, such as keeping its adapter initialized, credentials validated, configuration prepared, and connection setup minimized.

Clearly distinguish between a genuinely connected hot standby and a provider that is merely prepared for faster activation.

### 4.7.3 Instant Automatic Failover

When the active transcription agent experiences a failure, the system must automatically promote the best available hot-standby agent.

The failover process must not wait for the operator to manually restart transcription.

Detect failures such as:

- WebSocket disconnection.
- Provider session expiration.
- Authentication failure.
- Audio streaming failure.
- Persistent transcription timeout.
- Unexpected lack of transcript progress.
- Provider overload.
- Rate limiting.
- Server-side errors.
- Network interruption.
- Excessive transcription latency.
- Provider heartbeat failure.

Implement configurable health monitoring, heartbeat checks, timeout thresholds, and failure detection.

The system must distinguish between a temporary slow response and a genuine provider failure to avoid unnecessary switching.

### 4.7.4 Failover Sequence

When the active provider fails, execute the following sequence:

1. Detect the failure immediately.
2. Mark the active provider as degraded or unavailable.
3. Preserve the existing transcript and session state.
4. Identify the highest-priority healthy hot-standby provider.
5. Promote the standby provider to active status.
6. Feed the standby provider the most recent buffered audio needed to recover missing speech.
7. Resume live transcription.
8. Synchronize transcript timestamps.
9. Remove duplicated transcript segments.
10. Update the provider status panel.
11. Record the failover event in the session log.
12. Notify the operator without blocking the live broadcast interface.
13. Begin preparing a replacement standby provider in the background.

The goal is to achieve **sub-second to approximately 2-second failover where provider capabilities and network conditions permit**, rather than requiring the backup to initialize from scratch and potentially lose several seconds or minutes.

Do not claim guaranteed zero-gap transcription if the underlying provider cannot support it.

### 4.7.5 Rolling Audio Buffer and Transcript Recovery

Maintain a lightweight rolling audio buffer of approximately 5–10 seconds, configurable according to provider latency and system resources.

The buffer must support:

- Recovery of recent speech after a provider failure.
- Replay of buffered audio to a newly activated standby provider.
- Continuity across provider transitions.
- Accurate timestamp reconstruction.
- Duplicate segment detection.
- Transcript ordering.
- Prevention of missing speech during brief outages.

When a backup provider takes over, it must be able to process the relevant buffered audio rather than starting exclusively with speech spoken after the failure.

The system must intelligently reconcile:

- Transcript segments already produced by the previous provider.
- Newly recovered speech from the standby provider.
- Partial or interim transcript segments.
- Overlapping audio chunks.
- Repeated words or phrases.
- Timestamp differences between providers.

Use segment identifiers, audio time offsets, overlap detection, and transcript similarity checks to avoid duplicate transcript insertion.

Never delete previously finalized transcript segments simply because another provider produces a slightly different interpretation.

### 4.7.6 Automatic Standby Rotation and Recovery

After a failed provider has recovered:

- Do not immediately switch back to it.
- Keep the currently active healthy provider running.
- Reinitialize the recovered provider in the background.
- Validate its connectivity and readiness.
- Restore it to hot-standby status.
- Allow the operator or configured provider policy to decide when it can become primary again.

Implement configurable failback policies:

- Manual failback.
- Automatic failback after a stable recovery period.
- Keep the current provider active until the service ends.
- Return to the preferred provider at a safe transition point.

Prevent repeated switching between providers due to fluctuating network conditions.

### 4.7.7 Multiple Standby Agents

The architecture must support more than one standby provider.

Example configuration:

- Gemini Live: Active.
- Deepgram Nova-3: Hot Standby.
- AssemblyAI: Warm Standby.
- Groq Whisper: Prepared Backup.
- Cloudflare Workers AI: Secondary Backup.
- Mistral Voxtral: Optional Backup.
- Lightweight offline engine: Emergency Offline Fallback.

This configuration is an example, not a requirement to maintain every provider connection simultaneously.

The application must allow the operator to choose how many standby agents are maintained.

The default should prioritize fast recovery while avoiding unnecessary cloud charges, duplicate audio transmission, excessive connection usage, or provider quota consumption.

Only the active provider should normally perform full transcription.

### 4.7.8 Standby Provider Resource and Billing Management

The provider manager must account for provider-specific limitations.

Some APIs may charge for connected sessions, audio transmission, session duration, or other usage even when a provider is not actively generating transcripts.

Therefore:

- Verify each provider's actual standby and connection billing behavior.
- Avoid unnecessary continuous audio transmission to idle providers.
- Use persistent connections only when practical and permitted.
- Maintain provider-specific standby strategies.
- Allow standby providers to be disabled individually.
- Display potential standby resource usage where available.
- Never assume a hot standby is free simply because it is not actively transcribing.

Where maintaining a live connection is too expensive or unsupported, use a warm standby with the fastest practical activation path.

### 4.7.9 Standby Status Dashboard

Add a provider readiness dashboard showing:

| Provider | Role | Connection | Readiness |
|---|---|---|---|
| Gemini Live | Active | Connected | Transcribing |
| Deepgram | Hot Standby | Connected | Ready |
| AssemblyAI | Warm Standby | Prepared | Ready to Activate |
| Groq | Backup | Available | Not Initialized |
| Offline Engine | Emergency | Local | Available |

The actual status must reflect the provider's genuine connection and readiness state.

Include:

- Active provider.
- Standby provider.
- Connection status.
- Session readiness.
- Last successful heartbeat.
- Last transcript received.
- Average latency.
- Failover count.
- Last failover timestamp.
- Current recovery state.

### 4.7.10 Required Failover Testing

Test the following scenarios:

1. Primary provider disconnects unexpectedly.
2. Primary provider becomes unresponsive while its connection remains open.
3. Primary provider reaches a session duration limit.
4. Primary provider experiences a network timeout.
5. Standby provider is already connected and ready.
6. Standby provider is prepared but requires connection activation.
7. Multiple standby providers are available.
8. The first standby provider fails during promotion.
9. The primary provider recovers after failover.
10. The system experiences repeated intermittent failures.
11. Buffered audio contains speech already partially transcribed by the previous provider.
12. Provider switching occurs while the pastor is speaking continuously.

The application must demonstrate that a prepared standby can take over without requiring a full cold initialization.

**Final architectural requirement: Gloryflow must use an active-plus-hot-standby transcription model, with multiple pre-warmed backup agents, automatic health monitoring, intelligent failover, buffered audio recovery, transcript deduplication, and background standby replenishment. The purpose is to minimize transcription interruption and prevent the loss of sermon content when the active voice detection agent fails.**