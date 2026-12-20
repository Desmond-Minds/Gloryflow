# UNIVERSAL AI API KEY MANAGER, AUTOMATIC PROVIDER DETECTION & DYNAMIC MODEL INTEGRATION
## GLORYFLOW LIVE CHURCH BROADCAST ENGINE

### OBJECTIVE

Upgrade Gloryflow with a flexible, future-proof AI integration system that allows the administrator to add API keys for virtually any supported AI provider, whether the service is free, paid, or operates on a usage-based billing model.

The system must automatically identify the AI provider, validate the API key, discover the available models and capabilities where supported, and integrate the provider into the appropriate Gloryflow AI functions without requiring the developer to manually hardcode every new provider into the application.

The goal is to make Gloryflow adaptable to future AI models and services without repeatedly rebuilding its AI infrastructure.

### 1. UNIVERSAL API KEY MANAGEMENT PANEL

Create a dedicated **AI Providers & API Keys** section within the application settings.

The panel must allow administrators to:

- Paste API keys from different AI providers.
- Add multiple API keys from the same provider, if necessary.
- Add keys for both free and paid AI services.
- Label each key with a custom name for easy identification.
- Select the intended purpose of each provider, such as transcription, Bible matching, sermon analysis, image generation, translation, or general AI processing.
- Enable or disable individual providers.
- Set provider priorities and fallback preferences.
- Remove or replace keys when they expire or become invalid.
- Test each connection before enabling it for live use.
- View provider status, available models, supported capabilities, and relevant usage limits.

The interface must be designed to accommodate future providers, not just the providers currently integrated into Gloryflow.

### 2. AUTOMATIC AI PROVIDER IDENTIFICATION

When an administrator pastes an API key, the system should attempt to identify the provider automatically.

For example, when a key is entered, Gloryflow should:

1. Analyze the key format and any known provider-specific prefix or signature.
2. Compare it against the supported provider registry.
3. Identify the likely provider.
4. Use the appropriate official API endpoint or authentication method to validate the key.
5. Retrieve the provider's available models and capabilities, where the API supports discovery.
6. Confirm whether the account can access those models.
7. Display the detected provider and its available features.
8. Allow the administrator to confirm and save the integration.

Do not rely exclusively on API key prefixes. Some providers use similar formats, change key structures, or do not expose recognizable prefixes.

If the provider cannot be identified confidently, ask the administrator to select it manually rather than guessing.

### 3. AUTOMATIC MODEL DISCOVERY

After identifying and validating a provider, Gloryflow should automatically retrieve its available models whenever the provider offers a model-discovery endpoint.

The system should determine, where the provider exposes reliable information:

- Which models are available to the account.
- Which models support text generation.
- Which models support streaming responses.
- Which models support live audio input.
- Which models support speech-to-text transcription.
- Which models support image generation.
- Which models support multilingual processing.
- Which models support function calling or structured output.
- Which models can be used for low-latency real-time tasks.
- Which models require separate endpoints or special configurations.

The system must distinguish between a provider's advertised capabilities and the capabilities actually available through the administrator's account and API access.

If model discovery is unavailable, use a maintained provider configuration or allow the administrator to enter the model ID manually.

### 4. DYNAMIC AI PROVIDER REGISTRY

Build a modular provider registry that stores each provider's integration details separately from Gloryflow's main application logic.

Each provider configuration should include:

- Provider name and identifier.
- Official API base URL.
- Authentication method.
- API key reference.
- Model discovery endpoint, if available.
- Supported model identifiers.
- Supported AI capabilities.
- Request and response formats.
- Streaming support.
- Audio input and transcription support.
- Image generation support.
- Rate limits and concurrency restrictions, where known.
- Timeout and retry settings.
- Provider-specific error handling.
- Cost information, if available.
- Usage and billing limitations.
- Provider health and connection status.

Use modular adapters so that integrating a new provider does not require rewriting the transcription engine, Bible matching engine, sermon intelligence engine, or visual generation system.

### 5. AUTOMATIC AI FUNCTION ASSIGNMENT

After a provider has been added, Gloryflow should identify which application functions it can support and make it available for those functions.

For example:

- A speech-to-text model can be assigned to live sermon transcription.
- A multimodal model with audio support can be assigned to real-time audio processing.
- A text-generation model can be assigned to sermon contextualization and key-point extraction.
- An image-generation model can be assigned to AI Visuals and background creation.
- A multilingual model can be assigned to translation or language-aware transcription.

The administrator should be able to choose between:

**Automatic Assignment:** Gloryflow selects the most suitable available model based on its capabilities, speed, reliability, cost, and configured priorities.

**Manual Assignment:** The administrator chooses a specific provider and model for each AI function.

Never assign a model to a task simply because it belongs to a particular provider. Verify that the model actually supports the required task.

### 6. AUTOMATIC PROVIDER FALLBACK AND FUTURE COMPATIBILITY

If the currently assigned model becomes unavailable, Gloryflow should automatically identify another enabled provider with the necessary capabilities and attempt to switch to it according to the application's failover rules.

The system must:

- Maintain a list of eligible alternative providers for each AI task.
- Respect administrator-defined provider priorities.
- Avoid switching to a model that lacks the required capability.
- Preserve session state and relevant context during provider changes.
- Maintain transcript continuity when switching transcription providers.
- Avoid duplicate requests and unnecessary API calls.
- Notify the operator when a fallback occurs.
- Log provider failures and successful recovery.
- Allow the administrator to disable automatic fallback if desired.

Newly added providers should become available to the provider selection and fallback system without requiring changes to the main application architecture.

### 7. FREE AND PAID MODEL MANAGEMENT

The system must support providers with different pricing and access structures, including:

- Free API tiers.
- Free models with usage restrictions.
- Paid subscription-based services.
- Pay-as-you-go API services.
- Credit-based AI platforms.
- Providers offering both free and paid models.

Where pricing or usage information is available, display:

- Whether the model is free or paid.
- Known usage restrictions.
- Rate limits.
- Estimated usage costs.
- Current usage statistics, where accessible.
- Any applicable account quota or credit information.

Do not assume that a model is free simply because it has a free tier, or that an API key grants unlimited access.

If a provider does not expose billing information, clearly indicate that the cost or remaining quota cannot be verified by Gloryflow.

### 8. SECURE API KEY STORAGE

API keys must be handled securely.

Requirements:

- Never hardcode API keys into source code.
- Never expose secret keys in frontend JavaScript, browser storage, application logs, screenshots, or error messages.
- Store keys using secure encrypted storage appropriate to the Windows application architecture.
- Prefer Windows Credential Manager, DPAPI, or another appropriate secure credential-storage mechanism.
- Mask keys in the interface after saving.
- Allow administrators to reveal or replace keys only through an intentional secure action.
- Ensure keys are never included in diagnostic exports or application backups unless explicitly protected through a secure mechanism.
- Provide a clear way to revoke, replace, and disable credentials.
- Use a secure backend or local service to make API calls where necessary, rather than exposing credentials to an untrusted client environment.

If the application uses a local desktop architecture, design the security implementation accordingly and document its limitations.

### 9. PROVIDER TESTING AND DIAGNOSTICS

Every API integration should include a **Test Connection** function.

The test should report:

- Provider identification.
- API key validity.
- Authentication status.
- Model availability.
- Capability verification.
- Response latency.
- Connection reliability.
- Relevant quota or rate-limit information, if accessible.
- Any configuration errors.

Use clear statuses such as:

- Connected
- Valid Key
- Invalid Key
- Model Available
- Unsupported Capability
- Rate Limited
- Provider Unavailable
- Configuration Required

Provide meaningful error messages without exposing API keys or other sensitive information.

### 10. FUTURE PROVIDER INTEGRATION

Design the system so that future AI providers can be added through modular adapters or provider configuration files.

Where practical, support an extensible integration mechanism that can accommodate new providers with minimal developer intervention.

However, do not pretend that every AI service has a universal API format.

If a new provider uses a compatible API standard, allow Gloryflow to use that integration method where possible.

If it uses a proprietary API, require the appropriate adapter or configuration rather than attempting an unsupported connection.

The system should be able to discover new models from an already supported provider when the provider updates its API, without requiring a full application rebuild.

### 11. USER INTERFACE

Create a clean, easy-to-use provider management dashboard displaying:

- Provider name and logo.
- API key status.
- Available models.
- Assigned AI functions.
- Provider priority.
- Free or paid status, where verifiable.
- Connection health.
- Last successful connection.
- Usage information, where available.
- Test Connection button.
- Enable/Disable control.
- Edit and Remove options.

Include a global **AI Provider Health Dashboard** showing which AI systems are currently active, on standby, available for failover, disabled, or experiencing errors.

### 12. IMPLEMENTATION REQUIREMENTS

Before implementation:

1. Inspect the existing Gloryflow codebase and identify the current AI integration architecture.
2. Preserve existing working AI providers, models, functions, settings, and UI components.
3. Refactor the current integration system into a modular provider registry and adapter architecture.
4. Reuse existing implementations where they remain useful.
5. Avoid duplicating AI services or introducing unnecessary background processes.
6. Implement the API management panel and secure key storage.
7. Implement provider identification, validation, model discovery, and capability mapping.
8. Connect the registry to the existing transcription, Bible matching, sermon intelligence, and AI Visuals systems.
9. Test each provider integration and verify that fallback selection works.
10. Ensure the application remains responsive and does not overload the user's Windows PC.

Do not replace working functionality with mockups, placeholders, or simulated provider responses.

### FINAL REQUIREMENT

Gloryflow must evolve from a fixed list of hardcoded AI integrations into a flexible AI ecosystem.

An administrator should be able to paste an API key, have Gloryflow identify the provider, validate the credentials, discover available models, determine their capabilities, and make them available for appropriate application tasks.

The architecture must be designed for future AI providers and models, including services that do not exist at the time of implementation.

Prioritize security, accurate provider identification, real capability verification, modularity, automatic failover, and long-term compatibility.