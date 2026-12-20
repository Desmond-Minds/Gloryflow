# SYSTEM REFACTOR, AI ENGINE OPTIMIZATION & ARCHITECTURE UPGRADE
## GLORYFLOW LIVE CHURCH BROADCAST ENGINE
### Cloud-First AI Architecture | Ultra-Lightweight Offline Fallback | Real-Time Scripture Projection | Multi-Agent Sermon Intelligence | AI Visual Generation

---

# 1. PROJECT OBJECTIVE AND CORE ARCHITECTURAL DIRECTIVE

Upgrade and refactor the existing Gloryflow Live Church Broadcast application into a highly responsive, intelligent, cloud-first church media and scripture projection platform.

The primary objective is to eliminate the performance problems caused by heavy offline AI models, establish a robust multi-provider cloud AI infrastructure, and implement a properly separated three-agent architecture for real-time transcription, scripture detection, and sermon intelligence.

The upgraded application must be capable of operating throughout a complete church service lasting approximately 2–3 hours without transcription interruptions, UI freezing, excessive CPU/RAM consumption, or loss of session data.

The system must be designed around the following principles:

- Cloud-first AI processing.
- Minimal local CPU, RAM, and GPU consumption.
- Ultra-responsive user interface.
- Real-time speech transcription.
- Independent AI processing pipelines.
- Automatic provider failover and reconnection.
- Persistent, timestamped sermon transcripts.
- Intelligent Bible passage detection and projection.
- Automatic and manual broadcast control.
- Background sermon analysis without interrupting live transcription.
- AI-generated thematic backgrounds and announcement slides.
- A single, extremely lightweight offline fallback.
- Preservation of existing functional application features.

**IMPORTANT: This is an architectural refactor and targeted feature upgrade, not a complete application rewrite.**

Before modifying the codebase, inspect the existing application architecture, dependencies, AI integrations, Bible database, transcription workflows, scripture matching engine, broadcast output components, UI layouts, session storage, and existing working features.

Identify which components should be retained, optimized, replaced, or extended.

Do not discard existing working Bible matching, scoring, projection, or UI functionality merely because a new architecture is being introduced.

Reuse existing components wherever practical and refactor only the parts that genuinely require architectural improvement.

---

# 2. CRITICAL PERFORMANCE CLEANUP: REMOVE HEAVY LOCAL AI INFRASTRUCTURE

## 2.1 Complete Removal of Heavy Offline AI Models

The existing application contains or may contain heavy offline AI infrastructure that contributes to excessive CPU usage, RAM consumption, PC lag, and unnecessary background processing.

Completely remove the application's heavy local AI inference infrastructure, including:

- Large locally downloaded Whisper models.
- Heavy offline speech recognition engines.
- Locally hosted large language models.
- Large local AI embedding models.
- Local model inference runners that continuously consume system resources.
- Heavy model download and installation workflows.
- Model upload interfaces designed for large AI model files.
- Local model file selection and configuration panels.
- Background model initialization processes.
- Unnecessary local AI workers and inference services.
- Any redundant AI infrastructure that is no longer needed under the cloud-first architecture.

Examples of infrastructure to remove include local implementations of:

- Whisper Large V3 Turbo.
- Large Whisper variants.
- Heavy offline transcription models.
- Local LLM inference frameworks.
- Large locally loaded semantic AI models.

Remove the associated UI components, model management interfaces, backend services, and unused dependencies where they are exclusively responsible for this infrastructure.

Do not leave inactive model runners, hidden background services, or unnecessary packages consuming resources after removing their UI.

## 2.2 Retain One Ultra-Lightweight Offline Emergency Fallback

The application must retain exactly one lightweight offline transcription fallback.

This fallback must remain dormant unless the primary cloud transcription infrastructure becomes unavailable or the operator explicitly activates offline mode.

Preferred options include:

- Browser Web Speech API, where supported and genuinely available offline.
- Vosk Small English model.
- Whisper Tiny English, only if benchmarking confirms acceptable resource consumption.

The fallback must be selected based on actual compatibility, performance, licensing, and offline capability.

Do not assume the Web Speech API works offline in every browser or Windows environment.

The fallback must be capable of providing basic transcription continuity during complete internet failure, even if its accuracy is lower than the cloud transcription providers.

It should use the application's existing local Bible database and lightweight keyword matching engine to identify possible scripture references.

Where appropriate, retain SQLite FTS5, indexed Bible text searches, regex reference detection, and lightweight local keyword matching.

The offline fallback must not activate unnecessary heavy AI models.

## 2.3 Zero-Lag Application Architecture

The refactor must prioritize responsiveness.

The following must never run synchronously on the main UI thread:

- Cloud API requests.
- Audio encoding.
- Audio chunk processing.
- Long transcript analysis.
- Bible passage ranking across large datasets.
- Image generation requests.
- Sermon summarization.
- Announcement extraction.
- Database migration or bulk processing.
- Large transcript rendering or export operations.

Use appropriate asynchronous workers, background queues, streaming APIs, and non-blocking database operations.

The UI should update progressively as results arrive.

The application must remain responsive during:

- Live transcription.
- Bible passage detection.
- Auto-projection.
- Periodic sermon analysis.
- AI image generation.
- API reconnection.
- Transcript loading and saving.

Do not solve performance problems by simply disabling existing functionality.

Optimize the architecture so all necessary features can operate concurrently without creating unnecessary resource consumption.

---

# 3. MULTI-PROVIDER CLOUD SPEECH-TO-TEXT ENGINE

## 3.1 Build a Unified STT Provider Manager

Implement a centralized Speech-to-Text Provider Manager responsible for coordinating all available transcription services.

This manager must provide:

- Provider registration and configuration.
- Provider availability checks.
- Authentication and API key validation.
- Connection initialization.
- Audio streaming and chunk delivery.
- Provider health monitoring.
- Latency measurement.
- Error detection.
- Automatic failover.
- Reconnection management.
- Session continuity.
- Transcript normalization.
- Duplicate transcript prevention.
- Provider status reporting.
- Recovery from temporary network failures.

The provider manager must expose a unified transcription interface so the rest of the application does not need to know which provider is currently active.

All providers must return transcript data through a common internal structure.

Suggested normalized transcript structure:

- Session ID.
- Provider ID.
- Segment ID.
- Speaker ID, if available.
- Transcript text.
- Start timestamp.
- End timestamp.
- Interim or finalized status.
- Confidence score, where available.
- Provider-specific metadata.
- Language or locale.
- Audio chunk reference, where applicable.

Provider-specific differences must be handled internally by the STT manager.

Do not allow individual AI providers to create separate transcript databases or independently manipulate the broadcast interface.

## 3.2 Primary Transcription Provider: Gemini Live API

Integrate Gemini Live as the preferred primary real-time transcription and audio understanding provider.

Use the currently supported Gemini Live model and API configuration verified against the official Google documentation.

Do not blindly hardcode speculative or obsolete model identifiers such as `gemini-live-1`, `gemini-3.8-live`, or other unverified names.

If the intended model identifiers are unavailable, automatically select the best currently supported equivalent and clearly document the selected model.

The Gemini Live integration must support:

- Native real-time audio streaming where supported.
- Low-latency transcription.
- Continuous speech recognition.
- Interim transcription updates.
- Finalized transcript segments.
- Context-aware speech recognition.
- Long-duration service sessions.
- Automatic connection recovery.
- Session continuation where supported.
- Graceful fallback to another provider.
- Nigerian English and church vocabulary optimization.

### Long-Service Session Management

Church services can last 2–3 hours or longer.

Design the connection manager to prevent long-duration sessions from terminating unexpectedly.

Where the provider imposes session-duration or connection restrictions:

- Detect session limits before they become critical.
- Use a configurable planned reconnection interval.
- Prepare a standby provider or replacement session.
- Maintain a rolling audio buffer.
- Preserve the current transcript context.
- Reconnect before the existing connection expires where possible.
- Resume transcription without creating transcript gaps.
- Prevent duplicate transcription during provider transitions.
- Ensure the replacement connection receives enough recent context to maintain continuity.

Do not assume that reconnecting a WebSocket automatically preserves the previous model session.

Implement the appropriate session renewal or restart workflow based on the provider's actual capabilities.

The target is uninterrupted transcription across a complete church service, even when individual provider connections must be renewed.

## 3.3 Nigerian English, Nigerian Pidgin, and Church Vocabulary Optimization

Configure the transcription engine specifically for the linguistic environment of Nigerian churches.

The system must be optimized to recognize:

- Nigerian English accents.
- Nigerian preaching cadence.
- Local pronunciation patterns.
- Nigerian Pidgin expressions.
- Biblical terminology.
- Christian theological vocabulary.
- Names of Bible books.
- Names of biblical characters.
- Names of prophets and apostles.
- Christian declarations and sermon expressions.
- Common church phrases.
- Nigerian names and culturally relevant expressions.

Examples of terms that should be recognized accurately include:

- Jesus Christ.
- Holy Spirit.
- Holy Ghost.
- Jehovah.
- Yahweh.
- Emmanuel.
- Hallelujah.
- Hosanna.
- Redemption.
- Sanctification.
- Righteousness.
- Justification.
- Resurrection.
- Covenant.
- Prophecy.
- Apostles.
- Pentecost.
- Disciple.
- Deliverance.
- Salvation.

The application must support configurable vocabulary lists and provider-specific vocabulary boosting where available.

### Congregation Noise Handling

The system must distinguish the pastor's primary speech from common congregation responses and background sounds.

Examples include:

- Amen.
- Hallelujah.
- Praise the Lord.
- Background music.
- Singing.
- Applause.
- Congregational shouting.

Do not indiscriminately remove every instance of these words.

Instead, use contextual filtering, speaker identification where available, and confidence-based noise handling.

The goal is to prioritize the pastor's speech while preserving meaningful sermon content.

If congregation responses are captured, they should not overwrite or disrupt the primary sermon transcript.

---

# 4. CLOUD STT PROVIDERS: RETAIN, OPTIMIZE, AND EXPAND

Integrate the following providers into the unified STT manager.

All provider integrations must use currently supported APIs, model identifiers, and configuration parameters verified against official provider documentation.

Do not invent endpoints, model names, or unsupported language codes.

## 4.1 Deepgram

Retain and optimize the existing Deepgram integration.

Preferred model:

- Nova-3, subject to current availability and compatibility.

Configure the provider with supported options for:

- English language recognition.
- Smart formatting.
- Interim results.
- Word-level timestamps.
- Endpointing.
- Utterance finalization.
- Keyterm boosting.
- Nigerian English vocabulary optimization.
- Biblical terminology.
- Speaker identification, where supported.

Use `en-NG` only if it is a supported language or locale identifier for the selected model and endpoint.

If unsupported, select the closest compatible English configuration and apply vocabulary and contextual optimizations instead.

The integration must be capable of serving as a primary or standby transcription provider.

## 4.2 AssemblyAI

Retain and optimize the existing AssemblyAI integration.

Preferred model:

- Universal Streaming, subject to current availability.

Configure supported features for:

- Real-time transcription.
- Interim results.
- Final transcript segments.
- Word timestamps.
- Speaker labels.
- Custom vocabulary boosting.
- Biblical names.
- Nigerian English vocabulary.
- Church-specific language.

The integration must expose the same normalized transcript structure used by all other providers.

## 4.3 Groq Speech-to-Text

Integrate Groq-hosted Whisper transcription as an additional cloud fallback.

Preferred model:

- Whisper Large V3 Turbo, subject to current availability.

Use chunked audio transcription when native streaming is unavailable.

The system must:

- Split audio into manageable chunks.
- Preserve chunk ordering.
- Maintain timestamp offsets.
- Prevent duplicate transcript segments.
- Reconstruct continuous speech across chunk boundaries.
- Add contextual hints for Nigerian English and church vocabulary where supported.
- Avoid sending overlapping chunks that cause repeated transcription.

Groq should function as a fast cloud transcription fallback rather than a continuously duplicated primary transcription service.

## 4.4 Cloudflare Workers AI

Integrate Cloudflare Workers AI as an additional cloud or edge transcription option.

Preferred model:

- Whisper Large V3 Turbo, or the closest currently supported transcription model.

Verify actual model availability, pricing, account requirements, and API limitations.

Use this provider when it offers a practical alternative to the primary transcription infrastructure.

The provider manager must not assume that a free-tier endpoint supports unlimited continuous streaming.

Where request limits or duration restrictions exist, implement chunking and provider-specific retry handling.

## 4.5 Mistral Voxtral

Integrate Mistral Voxtral as an optional multilingual and accented speech transcription backup.

Use the currently supported transcription model and endpoint.

Evaluate its performance against:

- Nigerian English.
- Church vocabulary.
- Long-form preaching.
- Audio chunk continuity.
- Transcript accuracy.
- Response latency.

The provider must be configurable as a standby or manually selected transcription service.

## 4.6 Provider Priority and Automatic Failover

Implement a configurable provider priority system.

Suggested initial priority:

1. Gemini Live.
2. Deepgram Nova-3.
3. AssemblyAI Universal Streaming.
4. Groq Whisper Large V3 Turbo.
5. Cloudflare Workers AI.
6. Mistral Voxtral.
7. Lightweight offline fallback.

This order must remain configurable.

The provider manager must distinguish between:

- Active primary provider.
- Warm standby provider.
- Available backup providers.
- Temporarily unavailable providers.
- Disabled providers.
- Offline fallback.

Do not continuously run all cloud transcription providers against the same audio stream unless explicitly configured for benchmarking or redundancy.

The default architecture should use one active transcription provider and prepare a standby provider for rapid failover.

Where practical, maintain a lightweight rolling audio buffer so a backup provider can recover speech missed during a primary provider failure.

---

# 5. THREE-AGENT REAL-TIME PROCESSING ARCHITECTURE

Implement three independent AI processing agents with clearly separated responsibilities.

These agents must communicate through an asynchronous event-driven pipeline.

No agent should block the execution of another.

The three agents must share a common session store and event bus but must not independently manipulate the UI or duplicate the same processing tasks.

## AGENT 1: REAL-TIME TRANSCRIPTION AND TIMESTAMP LOGGER

### Primary Responsibility

Agent 1 is responsible exclusively for continuous audio capture, speech transcription, transcript normalization, and persistent transcript logging.

It must listen to the live mixer, selected microphone, or configured audio input and convert speech into transcript segments as quickly and accurately as possible.

### Core Functions

- Receive audio from the existing audio capture engine.
- Send audio to the active STT provider.
- Process interim transcription updates.
- Finalize completed transcript segments.
- Normalize provider-specific transcript formats.
- Attach timestamps.
- Preserve segment ordering.
- Store finalized transcript segments.
- Publish transcript events to Agent 2 and Agent 3.
- Recover from provider disconnections.
- Maintain continuous session logging.

### Timestamp Requirements

Every finalized transcript segment must have an accurate timestamp.

Use the service session's elapsed time as the primary reference.

Display timestamps in the format:

`[HH:MM:SS]`

Store the full timestamp metadata internally, including the actual session start time and absolute time where appropriate.

Do not rely exclusively on wall-clock time for transcript ordering.

### Persistent Transcript Storage

Every finalized transcript segment must be immediately persisted to the application's session store.

The transcript must survive:

- Temporary internet failure.
- Provider switching.
- Application panel switching.
- AI agent restarts.
- Session recovery.
- Application closure and reopening, subject to normal persistence rules.

The application must support loading previous transcripts and resuming analysis without retranscribing the entire sermon.

### Transcript Buffering

Maintain a rolling audio buffer of approximately 5–10 seconds or another configurable interval suitable for the selected provider.

This buffer must:

- Remain lightweight.
- Avoid excessive memory consumption.
- Support provider failover.
- Preserve recent speech during connection recovery.
- Prevent duplicate transcript insertion.
- Be released or rotated as it becomes unnecessary.

Agent 1 must never wait for Agent 2 or Agent 3 before processing or saving transcript segments.

---

## AGENT 2: INSTANT SCRIPTURE DETECTION, MATCHING, AND FUNCTION LINKER

### Primary Responsibility

Agent 2 must continuously monitor finalized transcript segments from Agent 1 and identify Bible references, quotations, paraphrases, and contextual scripture matches.

It must operate event-driven rather than waiting for periodic sermon summaries.

As soon as a new finalized transcript segment arrives, Agent 2 should begin scripture detection and matching.

### Contextual Processing

Use a sliding transcript context window containing the last 2–3 sentences or an equivalent configurable context length.

This context window should help the system interpret incomplete quotations, references, pronouns, and contextual statements.

Do not send the entire sermon transcript to the scripture matching engine for every new sentence.

### Bible Detection Capabilities

The engine must identify:

1. Explicit Bible references.
2. Direct Bible quotations.
3. Partial quotations.
4. Near-verbatim quotations.
5. Loose Bible paraphrases.
6. Scripture-based declarations.
7. Biblical stories.
8. Parables.
9. References to biblical characters and events.
10. Contextual references where the pastor does not explicitly mention the chapter or verse.

Examples include:

- "John chapter three verse sixteen."
- "For God so loved the world."
- "The Lord is my shepherd."
- "Though I walk through the valley of the shadow of death."
- "The story of the prodigal son."
- "Let everything that has breath praise the Lord."
- "We are more than conquerors through Christ."

### Bible Database Integration

Connect Agent 2 directly to the application's existing local Bible database.

The application must support its existing SQLite or JSON Bible library structure.

Bible text lookup must remain local and extremely fast.

Do not send the entire Bible database to a cloud AI model for every matching request.

Use a hybrid detection architecture:

- Fast local keyword and phrase search.
- Explicit reference detection.
- Existing Bible matching and scoring engine.
- Indexed verse lookup.
- Lightweight semantic or contextual matching where needed.
- Cloud AI contextual assistance only when the local engine cannot resolve the passage confidently or when additional interpretation is genuinely useful.

The Bible database should be indexed and optimized to allow near-instant verse retrieval.

## 5.1 SCRIPTURE MATCH CONFIDENCE SCORING

Preserve and enhance the existing Bible matching and scoring logic.

Every detected passage must receive a confidence score between 0% and 100%.

The score must reflect actual matching evidence, including:

- Exact phrase overlap.
- Distinctive word overlap.
- Quote similarity.
- Phrase order.
- Semantic similarity.
- Contextual relevance.
- Explicit Bible references.
- Biblical story identification.
- Agreement between multiple matching signals.
- Confidence in the selected Bible translation.

The system must avoid assigning excessively high scores to vague or generic religious phrases.

Use calibrated scoring rules rather than allowing a single weak keyword match to trigger automatic scripture projection.

The existing scoring system must be inspected before modifications are made.

Retain proven scoring components and improve them incrementally.

## 5.2 AUTOMATIC BROADCAST ROUTING RULES

Implement the following routing logic.

### High-Confidence Scripture Match: 80% and Above

When a scripture passage receives a confidence score of 80% or higher:

- Automatically load the highest-scoring passage into the Live Output Broadcast view.
- Update the projected scripture text immediately.
- If Auto-Live mode is enabled, automatically push the passage to the live output.
- If Auto-Live mode is disabled, prepare the passage in the live output preview without forcing it onto the broadcast screen.
- Keep other high-scoring alternative passages visible in the Suggestions Panel.
- Allow the operator to switch to an alternative with one click.
- Preserve the existing manual override workflow.

The system must not allow a new candidate to unnecessarily overwrite a manually locked or operator-selected passage.

### Medium- and Low-Confidence Scripture Matches: Below 80%

When a scripture passage receives a confidence score below 80%:

- Keep it exclusively in the Suggestions Panel.
- Do not automatically load it into the Live Output Broadcast.
- Do not interrupt the currently projected scripture.
- Allow the operator to review and select the passage manually.
- Display its confidence score and matching explanation.

### Existing Projection Logic

Retain all existing working projection rules.

Automatic scripture projection must remain distinct from:

- Key sermon points.
- AI summaries.
- Pastor's punchlines.
- Announcements.
- General religious statements.
- Loose contextual commentary.

Do not allow Agent 2 to automatically broadcast arbitrary AI-generated interpretations.

Only scripture candidates that meet the defined confidence and routing criteria may enter the automatic scripture projection workflow.

---

# 6. AGENT 3: PERIODIC SERMON INTELLIGENCE AND ANNOUNCEMENT EXTRACTOR

## 6.1 Primary Responsibility

Agent 3 is responsible for analyzing the accumulated sermon transcript and extracting useful sermon intelligence.

It must run asynchronously and must never interrupt live transcription or scripture detection.

### Analysis Schedule

Provide a configurable analysis interval.

Suggested options:

- Every 3 minutes.
- Every 5 minutes.
- Every 10 minutes.
- Manual analysis only.

Default interval:

5 minutes.

The agent must analyze only the new transcript segments since the previous successful analysis, together with enough relevant historical context to maintain continuity.

It should not repeatedly process the entire sermon from the beginning unless the operator explicitly requests a full reanalysis.

### Background Processing Requirements

- Execute analysis in a background worker.
- Use asynchronous cloud AI requests.
- Avoid blocking the main UI.
- Avoid blocking Agent 1.
- Avoid blocking Agent 2.
- Prevent duplicate analysis requests.
- Handle slow AI responses gracefully.
- Preserve previous results if a new request fails.
- Support cancellation and retry.
- Maintain chronological ordering of results.

All outputs must be displayed in dedicated app panels.

## 6.2 PASTOR'S PUNCHLINES AND QUOTABLE DECLARATIONS

Extract powerful, meaningful, memorable statements from the pastor's speech.

The system should identify:

- Strong sermon one-liners.
- Memorable theological statements.
- Prophetic declarations.
- Motivational declarations.
- Powerful concluding statements.
- Short, impactful sermon expressions.
- Statements suitable for social media.
- Statements suitable for broadcast lower thirds.

For each extracted punchline, provide:

- Exact transcript quotation.
- Timestamp.
- Relevant sermon context.
- Optional cleaned-up caption.
- Confidence that the quotation is faithful to the transcript.
- Suggested visual presentation format.

Do not fabricate quotations or rewrite the pastor's statement in a way that changes its meaning.

If a punchline is edited for clarity, retain the original quotation separately.

### Projection and Media Integration

Each punchline must be available for:

- One-click lower-third projection.
- Sermon quote cards.
- Social media graphics.
- AI-generated visual cards.
- Local transcript search.

The punchline extraction panel must remain separate from the live scripture projection panel.

---

## 6.3 KEY SERMON POINTS AND STRUCTURED OUTLINE

Agent 3 must continuously identify and organize the main ideas of the sermon.

Extract:

- Main sermon title or theme.
- Primary message.
- Main sermon points.
- Sub-points.
- Supporting explanations.
- Supporting scriptures.
- Biblical examples.
- Practical applications.
- Important declarations.
- Concluding lessons.

Maintain a structured chronological outline.

As the sermon progresses, update the outline intelligently rather than creating a new unrelated list every five minutes.

The system must preserve continuity between earlier and later sermon points.

If the pastor revises, expands, or corrects an earlier point, the outline should reflect that change without unnecessarily duplicating the same information.

Allow the operator to manually edit, reorder, pin, or delete extracted points.

---

## 6.4 RUNNING SERMON SUMMARY AND FINAL MESSAGE SUMMARY

Maintain a continuously updated summary of the sermon.

The summary must be concise, readable, and contextually accurate.

### Running Summary

During the service, provide:

- Main theme.
- Key arguments.
- Major scripture references.
- Important examples.
- Main spiritual lessons.
- Practical applications.
- Current direction of the message.

Update the summary at each configured analysis interval.

Avoid repeating the same information unnecessarily.

### Final Sermon Summary

At the end of the service, generate a complete sermon summary containing:

- Sermon title or theme.
- Main message.
- Main points.
- Supporting scriptures.
- Significant illustrations.
- Key declarations.
- Practical lessons.
- Conclusion.
- Important announcements, where appropriate.

The final summary must be based on the saved transcript and extracted intelligence.

Allow the operator to export the summary as a text document, PDF, or other format supported by the application.

---

# 7. CONTEXTUAL CHURCH ANNOUNCEMENT DETECTION AND LIVE DISPLAY

Agent 3 must also detect church announcements in the sermon transcript.

This capability must operate both through lightweight real-time detection and periodic contextual analysis.

## 7.1 Announcement Categories

Identify announcements relating to:

- Upcoming Sunday services.
- Midweek services.
- Prayer meetings.
- Communion services.
- Thanksgiving services.
- Youth programs.
- Women's programs.
- Men's programs.
- Children's church.
- Weddings.
- Funerals and memorial services.
- Church conferences.
- Revival programs.
- Retreats.
- Outreach programs.
- Evangelism.
- Offering notices.
- Building projects.
- Church fundraising.
- Special meetings.
- Guest ministers.
- Venue changes.
- Service time changes.
- Registration deadlines.
- Important church notices.

The system must understand contextual announcement language.

For example:

"The women will be meeting next Wednesday by 5:30 in the evening."

"The youth program is coming up this Saturday."

"Everyone should remember that we have communion service next week."

"Please register before the end of the month."

These should be recognized as possible announcements even when the pastor does not use the word "announcement."

## 7.2 Announcement Extraction

For each detected announcement, extract:

- Announcement title.
- Event category.
- Event date.
- Event time.
- Venue.
- Target audience.
- Description.
- Required action.
- Registration information.
- Supporting transcript quotation.
- Timestamp.
- Confidence score.

Convert raw spoken language into a clean, readable announcement title.

Example:

Raw speech:

"Please remember that we are meeting on Wednesday for our midweek communion service. The time is five thirty in the evening."

Generated title:

"MIDWEEK COMMUNION SERVICE — WEDNESDAY, 5:30 PM"

The generated title must not contain unsupported details.

If the date, venue, or time is uncertain, mark the information as uncertain or omit it.

Resolve relative dates such as "next Wednesday" using the actual service date and the configured local timezone.

## 7.3 Announcement Slot and Projection Workflow

Create a dedicated Announcements Slot in the application.

Detected announcements must be queued there for operator review.

The operator must be able to:

- Review the extracted announcement.
- Edit the title.
- Correct the date or time.
- Approve the announcement.
- Reject false detections.
- Schedule the announcement.
- Project it immediately.
- Add it to a rotating announcement display.
- Save it for future services.

### Automatic Live Announcement Display

When an approved announcement is triggered or scheduled during the service:

- Display it directly on the Live Output Broadcast screen.
- Use the existing announcement or media projection layout.
- Trigger the configured visual transition.
- Flash or highlight the announcement only through a controlled, readable broadcast effect.
- Preserve the current live output state where appropriate.
- Allow the operator to interrupt, dismiss, or override the announcement.

Do not automatically project uncertain or unapproved announcement details without an explicit operator setting.

The application must provide a configurable policy for announcement automation.

Suggested modes:

1. Detection Only.
2. Operator Approval Required.
3. Approved Announcements Auto-Projection.
4. Scheduled Automatic Display.

The announcement engine must not interfere with live scripture projection unless the operator or configured broadcast rules explicitly allow it.

---

# 8. BUILT-IN GEMINI / NANO BANANA AI IMAGE GENERATION

Integrate AI image generation directly into the Gloryflow application.

The objective is to allow the application to generate worship-ready, scripture-ready, sermon-themed, and announcement-ready visual backgrounds without requiring the operator to leave the application.

## 8.1 AI Image Generation Provider

Use the currently supported Google image generation model or Nano Banana model through the appropriate Google API.

Do not assume that older identifiers such as `gemini-2.5-flash-image` or `imagen-3.0-generate-002` remain the best or currently supported choices.

Inspect the official model documentation and select the appropriate supported image generation endpoint.

Reuse the Google API configuration where compatible, but keep image generation permissions and model access separate from the transcription configuration.

If multiple image generation models are supported, allow the application to select the most appropriate model.

## 8.2 AI VISUALS AND BACKGROUND GENERATOR PANEL

Create a dedicated AI Visuals and Background Generator panel.

The panel must contain:

- Auto-Generate from Sermon Theme toggle.
- Manual Prompt input.
- Image style selector.
- Image aspect ratio selector.
- Image resolution selector, where supported.
- Generate button.
- Cancel generation button.
- Preview panel.
- Generated image gallery.
- Apply to Live Scripture Background button.
- Apply to Punchline Card button.
- Apply to Announcement Slide button.
- Save to Gallery button.
- Regenerate button.
- Generation status indicator.

The panel must operate asynchronously and remain responsive while an image is being generated.

## 8.3 AUTOMATIC IMAGE GENERATION FROM SERMON THEME

When Auto-Generate from Sermon Theme is enabled:

- Read the current sermon theme from Agent 3.
- Extract the main sermon concept.
- Identify the dominant biblical or theological subject.
- Construct a visual generation prompt.
- Generate an appropriate background image.
- Save the image locally.
- Add it to the generated image gallery.
- Make it available for one-click application to the broadcast output.

The image generation system should understand themes such as:

- Faith.
- Hope.
- Redemption.
- Salvation.
- Grace.
- Resurrection.
- Prayer.
- Worship.
- Divine provision.
- Spiritual warfare.
- The Holy Spirit.
- Biblical covenant.
- Forgiveness.
- Christian transformation.
- Thanksgiving.
- God's promises.

The generated image must visually reflect the sermon theme.

Avoid unnecessary visual clutter.

Prioritize:

- High-quality composition.
- Clear focal point.
- Suitable contrast.
- Professional church broadcast aesthetics.
- Clean scripture backgrounds.
- Appropriate negative space for scripture text.
- Appropriate negative space for titles and captions.
- Readability when text is projected over the background.

Do not generate text inside the image unless explicitly requested.

All scripture text, announcement titles, and punchline captions should be rendered through the application's existing text overlay engine rather than relying on image-generated lettering.

## 8.4 MANUAL IMAGE PROMPT MODE

The operator must be able to enter a custom prompt.

Examples:

- "Generate a cinematic background of a shepherd walking through a peaceful green valley, inspired by Psalm 23."
- "Generate a warm golden worship background with subtle clouds and a soft light beam."
- "Generate a dramatic biblical wilderness scene with clean negative space for scripture projection."
- "Generate a professional church announcement background with elegant gold and navy visual elements."

The system must support prompt editing and regeneration.

## 8.5 AUTOMATIC IMAGE SAVING AND LOCAL GALLERY

Every successfully generated image must be saved to a local application-managed directory.

Preferred directory:

`Gloryflow/GeneratedBackgrounds`

The application should automatically create the directory if it does not exist.

Each image must have associated metadata, including:

- Image ID.
- Filename.
- Generation timestamp.
- Prompt.
- Sermon theme.
- Image generation model.
- Image dimensions.
- Image category.
- Usage status.
- Associated sermon session, where applicable.

The gallery must allow the operator to:

- Preview images.
- Search generated backgrounds.
- Apply images to live scripture projection.
- Apply images to punchline cards.
- Apply images to announcements.
- Rename images.
- Delete images.
- Reuse images in future services.

Generated images must remain available after the application is closed and reopened.

Do not store all generated images exclusively in temporary memory.

---

# 9. CENTRALIZED API SETTINGS DRAWER AND PROVIDER STATUS MANAGEMENT

Create a centralized API Settings Drawer for managing all cloud AI providers.

The drawer must contain configuration sections for:

- Google Gemini Live.
- Google AI Image Generation.
- Deepgram.
- AssemblyAI.
- Groq.
- Cloudflare Workers AI.
- Mistral Voxtral.
- Offline fallback engine.

## 9.1 API KEY MANAGEMENT

All API keys must be managed through a secure centralized configuration system.

The settings interface must support:

- Entering API keys.
- Updating API keys.
- Removing API keys.
- Testing API connectivity.
- Validating authentication.
- Enabling or disabling providers.
- Selecting the primary provider.
- Selecting standby providers.
- Configuring failover priority.
- Viewing connection health.
- Viewing request errors.
- Viewing latency.
- Viewing current provider status.

API keys must never be exposed in frontend source code, public repositories, browser logs, transcript exports, or application error messages.

Where appropriate, use secure local credential storage, encrypted settings, or a protected backend service.

If the application uses a browser-only architecture, do not pretend that browser-stored API keys are fully secure.

Clearly document the actual security model.

## 9.2 PROVIDER STATUS INDICATORS

Every provider must display a clear status.

Suggested statuses:

- Active.
- Standby.
- Connecting.
- Reconnecting.
- Available.
- Disabled.
- Authentication Error.
- Rate Limited.
- Temporarily Unavailable.
- Offline Fallback.
- Connection Failed.

The status panel must also display:

- Current model.
- Provider latency.
- Last successful connection.
- Last error.
- Failover history.
- Current transcription session status.

The operator must be able to identify which AI provider is currently processing the sermon.

## 9.3 ZERO-BLOCKING SETTINGS INTERFACE

All provider testing and connection initialization must occur asynchronously.

Opening the API Settings Drawer must never trigger all providers to initialize simultaneously.

Only the selected provider and configured standby providers should be actively initialized.

The drawer must remain responsive even when an API is unavailable or experiencing a timeout.

---

# 10. EVENT-DRIVEN AGENT COORDINATION AND SHARED SESSION STATE

Implement a lightweight event-driven communication architecture.

The three agents must communicate through structured events and shared persistent session state.

Suggested events include:

- `audio.session.started`
- `audio.session.stopped`
- `audio.chunk.available`
- `transcription.interim.updated`
- `transcription.segment.finalized`
- `transcription.provider.failed`
- `transcription.provider.switched`
- `transcription.provider.reconnected`
- `scripture.candidate.detected`
- `scripture.match.scored`
- `scripture.broadcast.ready`
- `scripture.broadcast.approved`
- `scripture.suggestion.updated`
- `sermon.analysis.started`
- `sermon.analysis.completed`
- `sermon.summary.updated`
- `sermon.punchline.detected`
- `sermon.keypoint.detected`
- `announcement.detected`
- `announcement.approved`
- `announcement.scheduled`
- `announcement.broadcast.triggered`
- `image.generation.started`
- `image.generation.completed`
- `image.generation.failed`

Each event must contain the necessary session ID, timestamp, payload, and processing metadata.

The event system must support:

- Independent agent execution.
- Retry handling.
- Duplicate event prevention.
- Failure recovery.
- Session isolation.
- Ordered transcript processing.
- Persistent event history where necessary.

Do not create an architecture where all three agents must execute sequentially for every transcript segment.

The system must allow:

Agent 1 to continue transcription while Agent 2 detects scriptures and Agent 3 analyzes sermon intelligence.

---

# 11. UI PRESERVATION AND INTEGRATION REQUIREMENTS

Preserve the existing working application interface.

Do not redesign the entire application unnecessarily.

Retain:

- Existing live broadcast output.
- Existing scripture projection screen.
- Existing Suggestions Panel.
- Existing Bible library interface.
- Existing manual scripture selection.
- Existing translation selection.
- Existing media controls.
- Existing live service controls.
- Existing sermon mode controls.
- Existing transcript interface, where functional.
- Existing working scoring and matching workflows.

Add new components only where needed.

Integrate the new AI architecture into the current interface in a way that feels native to the existing application.

New components should include:

- Unified AI Provider Manager.
- API Settings Drawer.
- Agent Status Panel.
- Live Transcription Status.
- Sermon Intelligence Panel.
- Punchlines Panel.
- Key Sermon Points Panel.
- Running Summary Panel.
- Announcements Slot.
- AI Visuals and Background Generator.
- Provider Failover Notification.

Do not allow these new panels to overwhelm the existing operator dashboard.

The application must remain easy to operate during a live church service.

## Manual Control and Override

The media operator must retain full manual control over the broadcast output.

The operator must be able to:

- Pause automatic scripture projection.
- Lock the current scripture.
- Manually select a Bible passage.
- Change translations.
- Override AI scripture suggestions.
- Dismiss automatic announcements.
- Stop image generation.
- Disable sermon intelligence.
- Switch transcription providers.
- Activate offline fallback.
- Restore automatic mode.

Manual controls must always take precedence over AI automation.

---

# 12. DATA PERSISTENCE, RECOVERY, AND SESSION MANAGEMENT

The refactor must preserve all existing application data.

Do not delete or overwrite:

- Bible databases.
- Saved Bible translations.
- User settings.
- API configuration.
- Existing transcripts.
- Media assets.
- Saved announcements.
- Generated images.
- Existing service session records.

Implement appropriate database migrations if the new architecture requires additional tables or fields.

Use backward-compatible migrations wherever practical.

Every church service must have a persistent session record containing:

- Session ID.
- Service date.
- Session start time.
- Session end time.
- Audio source.
- Transcription provider history.
- Transcript segments.
- Bible passages detected.
- Projected scriptures.
- Sermon summary.
- Key sermon points.
- Punchlines.
- Announcements.
- Generated images.
- Session settings.

The application must be able to recover saved sermon data after an unexpected interruption.

If a provider fails, the existing transcript must not be lost.

If an AI agent crashes, the other agents must continue functioning where possible.

---

# 13. IMPLEMENTATION, TESTING, AND VALIDATION RULES

## 13.1 Inspect Before Modifying

Before writing or modifying code:

1. Inspect the complete existing application architecture.
2. Identify all AI models currently integrated.
3. Identify all offline model runners.
4. Identify all transcription providers.
5. Identify the current Bible database structure.
6. Identify the current scripture scoring engine.
7. Identify the current broadcast routing rules.
8. Identify the existing session persistence system.
9. Identify the existing audio capture and buffering pipeline.
10. Identify all existing working UI components.
11. Identify performance bottlenecks.
12. Identify dependencies that can safely be removed.
13. Identify dependencies that must be retained.
14. Prepare a refactor plan before implementing major changes.

Do not begin by blindly replacing existing files.

## 13.2 Incremental Implementation

Implement the refactor in manageable stages.

Recommended implementation order:

Stage 1: Remove heavy offline AI infrastructure and optimize application responsiveness.

Stage 2: Build the unified STT provider manager.

Stage 3: Integrate and validate the primary Gemini Live transcription provider.

Stage 4: Integrate Deepgram, AssemblyAI, Groq, Cloudflare, and Mistral providers.

Stage 5: Implement automatic failover and session reconnection.

Stage 6: Implement Agent 1 transcript persistence and timestamp logging.

Stage 7: Implement Agent 2 scripture matching and automatic broadcast routing.

Stage 8: Implement Agent 3 periodic sermon intelligence.

Stage 9: Implement contextual church announcement detection and projection.

Stage 10: Integrate Gemini/Nano Banana image generation.

Stage 11: Implement the centralized API Settings Drawer.

Stage 12: Integrate the new features into the existing UI.

Stage 13: Run performance, reliability, and regression tests.

Do not mark a stage as complete merely because the UI has been created.

The underlying functionality must actually work.

## 13.3 Required Validation Tests

Test the following scenarios:

### Performance Tests

- Application launches without loading heavy offline AI models.
- CPU and RAM usage remain low during idle operation.
- UI remains responsive during live transcription.
- Agent 3 analysis does not interrupt Agent 1.
- Bible matching does not block the UI.
- Image generation does not freeze the application.

### Transcription Tests

- Gemini Live successfully transcribes continuous preaching.
- Nigerian English is handled reasonably well.
- Church vocabulary is recognized accurately.
- Interim transcripts update without flickering or duplication.
- Finalized transcript segments are saved immediately.
- Timestamps remain correctly ordered.
- Long-service sessions survive planned reconnections.

### Failover Tests

- Primary provider disconnects.
- Standby provider activates.
- Audio buffering preserves recent speech.
- Transcription resumes.
- Duplicate segments are prevented.
- Provider status updates correctly.
- The application remains responsive.

### Scripture Tests

- Explicit Bible references are detected.
- Direct quotations are matched.
- Partial quotations are recognized.
- Paraphrases generate suggestions.
- Match scores remain calibrated.
- Passages scoring 80% or higher follow the configured automatic routing rules.
- Passages below 80% remain in Suggestions.
- Manual scripture selection overrides AI automation.
- Bible text loads quickly from the local database.

### Sermon Intelligence Tests

- Punchlines are extracted faithfully.
- Key sermon points remain organized.
- Running summaries update correctly.
- Final summaries include the major sermon themes.
- Analysis runs at the configured interval.
- Failed analysis requests do not destroy previous results.

### Announcement Tests

- Announcements are detected from natural preaching language.
- Event dates and times are extracted correctly.
- Relative dates are resolved using the service date.
- Uncertain information is clearly marked.
- Approved announcements can be projected.
- Scheduled announcements trigger correctly.
- Announcement projection does not unexpectedly interrupt scripture output.

### Image Generation Tests

- AI image generation works through the configured API.
- Images are generated asynchronously.
- Generated images are saved locally.
- Images remain available after application restart.
- Images can be applied to scripture backgrounds.
- Images can be applied to punchline cards.
- Images can be applied to announcement slides.
- Text overlays remain readable.

---

# 14. FINAL IMPLEMENTATION REQUIREMENTS

The completed application must satisfy the following requirements.

1. Heavy offline AI models are removed.
2. Only one lightweight offline emergency transcription fallback remains.
3. Cloud transcription is the default.
4. Multiple STT providers are available through one unified manager.
5. Provider failover and recovery are implemented.
6. Long-duration church services can be transcribed reliably.
7. Agent 1 continuously transcribes and saves timestamped speech.
8. Agent 2 independently detects and matches Bible passages.
9. Existing Bible scoring logic is preserved and improved.
10. High-confidence scripture matches follow the existing 80% automatic routing threshold.
11. Low-confidence passages remain in Suggestions.
12. Agent 3 independently extracts sermon intelligence.
13. Punchlines, sermon points, and summaries update periodically.
14. Church announcements are detected contextually.
15. Approved announcements can be automatically projected.
16. Gemini/Nano Banana image generation is integrated.
17. Generated images are automatically saved locally.
18. A centralized API Settings Drawer manages all providers.
19. Provider status and failover information are visible.
20. Existing working UI layouts remain intact.
21. Existing Bible libraries and session data are preserved.
22. The application remains responsive throughout live church services.
23. All AI operations are asynchronous and non-blocking.
24. Manual operator controls remain available at all times.

## FINAL INSTRUCTION TO THE CODING AI

Implement the architecture described above directly into the existing Gloryflow application.

Do not simply generate a proposal, mockup, static interface, or disconnected collection of components.

The goal is a fully integrated, functioning application.

Inspect the existing codebase, identify the correct integration points, preserve working functionality, and implement the new architecture using clean, modular, maintainable code.

Use the currently supported APIs and model identifiers for every external AI service.

Do not fabricate API capabilities or assume that a provider offers unlimited free access, uninterrupted streaming, or unsupported language configurations.

Where a feature depends on provider limitations, implement the best practical alternative and clearly document the limitation.

Do not leave critical features as placeholders.

Do not silently remove existing functionality.

Do not claim successful implementation without testing the relevant workflows.

If the project is too large to complete in a single pass, implement the changes incrementally, maintain a clear implementation checklist, and continue from the last completed stage without discarding earlier working code.

**The final result must be a stable, responsive, cloud-first Gloryflow Live Church Broadcast Engine capable of supporting real church services, intelligent scripture projection, automated sermon intelligence, contextual announcements, and AI-generated broadcast visuals without unnecessarily burdening the operator's PC.**