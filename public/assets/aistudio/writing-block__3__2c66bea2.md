# GLORYFLOW LIVE BROADCAST ENGINE
## OFFLINE MODEL MANAGEMENT, FLEXIBLE BIBLE REFERENCE DETECTION, LIVE OUTPUT SYNCHRONIZATION, DISPLAY FREEZE & NAVIGATION OPTIMIZATION

Inspect the existing Gloryflow codebase and implement the following changes. Preserve all existing working functionality, UI layouts, Bible databases, scripture matching logic, and live broadcast controls unless a specific change is requested below.

### 1. REMOVE THE EXISTING OFFLINE MODEL DOWNLOADS AND BUILT-IN FUNCTIONS

I noticed that the application still contains download links for offline AI models, alongside functions specifically designed to use those models.

For now, I want to simplify the offline AI architecture.

**Requirements:**

- Remove all existing offline AI model download links and download buttons from the application.
- Remove the existing built-in offline model functions and their associated model-specific processing logic.
- Remove outdated model installation instructions, download workflows, and unnecessary model management components.
- Do not retain the old offline models as selectable AI engines.
- Do not allow the application to automatically download or install offline models.

Instead, create a simple, flexible **Offline Model Upload & Assignment** section.

This section should allow the administrator to:

- Upload a lightweight offline AI model manually.
- Display the uploaded model in the offline model library.
- View its name, file format, size, and availability.
- Assign the uploaded model to a supported AI function.
- Enable, disable, replace, or remove the model.
- Verify that the uploaded model is compatible with the assigned function before activating it.

The system should not assume that every uploaded model supports every AI function.

Keep the architecture flexible enough to support lightweight offline models in the future, but do not bundle or download models automatically.

**Important:** Remove the old offline model download and execution implementations completely where they are no longer needed. Do not simply hide their buttons while leaving the old functionality active in the background.

Do not remove cloud AI integrations or the existing cloud-based transcription and processing systems.

### 2. FLEXIBLE BIBLE REFERENCE INPUT AND INTELLIGENT REFERENCE DETECTION

Under the **Live Output → Bible Picker** section, improve the scripture reference input field.

Currently, the reference detection system appears to be too restrictive and depends on specific book names, abbreviations, or formatting patterns.

I want users to be able to type Bible references naturally, without having to follow one rigid format.

For example, the following inputs should all be recognized as John 3:16:

- John 3:16
- john 3 16
- John 3, 16
- John chapter 3 verse 16
- Jn 3:16
- Jhn 3:16
- Jon 3:16

Similarly, the following should all be recognized as Psalm 23:3:

- Psalm 23:3
- Psalms 23:3
- Psalms 23 3
- Ps 23:3
- Psa 23:3
- Psal 23 verse 3

The system must support flexible spelling, common abbreviations, missing punctuation, extra spaces, and different natural typing patterns.

**Do not restrict detection to a small hardcoded list of abbreviations.**

For example, if a user types "Psalms 23:3" but the current matching system only recognizes "Ps", it must not return an error.

### 3. IMPROVED REFERENCE NORMALIZATION AND BOOK NAME MATCHING

Build a more intelligent Bible reference normalization system.

Before attempting to retrieve a passage, the system should:

- Normalize capitalization.
- Remove unnecessary punctuation.
- Handle missing colons and commas.
- Recognize common book abbreviations.
- Recognize minor spelling variations and likely typing errors.
- Support full book names and plural variations where applicable.
- Recognize natural-language reference formats.
- Correctly distinguish chapter numbers from verse numbers.
- Handle references containing verse ranges.
- Support references such as 1 John, 2 John, 1 Corinthians, 2 Corinthians, and similar numbered books.
- Avoid confusing similarly named books.
- Validate the final reference against the actual Bible database.

Use a robust book alias dictionary and intelligent fuzzy matching rather than relying exclusively on exact string comparisons.

Where multiple books could match a user input, provide the most likely result or ask the user to choose rather than silently selecting the wrong book.

The reference parser should be designed to accept a wide variety of user input while still returning accurate Bible passages.

### 4. AUTOMATIC BIBLE PICKER SYNCHRONIZATION WITH LIVE OUTPUT

Under the Live Output section, the Bible Picker should automatically synchronize with whichever scripture passage is currently being displayed on the live broadcast output.

For example:

If the AI automatically detects John 3:16 from the pastor's sermon and sends it to the live screen, the Bible Picker should automatically update to:

- Translation: The translation currently being displayed.
- Book: John.
- Chapter: 3.
- Verse: 16.

The selection menus should reflect the actual live scripture passage.

This synchronization must also work when:

- A scripture is sent live manually.
- A scripture is sent live automatically by the AI.
- The operator navigates to another verse using the Next Verse or Previous Verse controls.
- The operator selects a different translation.
- The system displays another detected scripture passage.
- The operator jumps directly to a new Bible reference.

The Bible Picker should always reflect the active scripture displayed on the live screen.

**Important:** Synchronization must not accidentally trigger duplicate broadcasts, overwrite pending suggestions, or interfere with the operator's manual selections.

Keep the live output state and Bible Picker selection synchronized through a reliable shared state mechanism.

### 5. FREEZE AND UNFREEZE LIVE DISPLAY

Add a **Freeze Display** and **Unfreeze Display** function to the Live Output section.

The operator should be able to freeze the currently displayed content so that it remains visible on the broadcast screen even while another scripture passage, key point, announcement, or visual is being prepared.

When the display is frozen:

- The current live content must remain unchanged on the output screen.
- Incoming AI scripture suggestions must not automatically replace the frozen content.
- Manual scripture selections and previews should still be possible.
- The operator should be able to prepare the next content in the background.
- The application should clearly indicate that the output is currently frozen.

When the operator clicks **Unfreeze Display**, the application should resume normal live output behavior.

Allow the operator to decide whether unfreezing should:

- Restore the most recently active content.
- Display the latest prepared content.
- Resume normal Auto-Live behavior.

Use a sensible default while allowing the operator to control the behavior.

**Important:** Freezing the output should not stop transcription, Bible reference detection, sermon intelligence, or other background AI processing. It should only prevent unwanted changes to the visible live display.

The freeze state must be managed separately from the AI processing state.

### 6. MAKE NEXT VERSE AND PREVIOUS VERSE BUTTONS FAST AND RESPONSIVE

The existing **Next Verse** and **Previous Verse** buttons under Live Output must be optimized.

Currently, these controls need to be much faster and more effective during live church broadcasting.

Requirements:

- Verse navigation must respond immediately to operator input.
- Do not trigger unnecessary AI processing when moving between verses.
- Do not perform a full Bible database search for every navigation action when the current passage is already known.
- Use the current Bible book, chapter, verse, and translation to retrieve the next or previous passage directly.
- Update the live output and Bible Picker selection together.
- Preserve the current translation when navigating.
- Handle chapter boundaries correctly.
- When moving from the last verse of a chapter, automatically move to the first verse of the next chapter.
- When moving backward from the first verse of a chapter, move to the final verse of the previous chapter.
- Handle the beginning and end of a Bible book safely.
- Prevent repeated clicks from causing delayed, out-of-order, or duplicate updates.
- Keep the buttons responsive even while transcription and AI sermon processing are running in the background.

The navigation controls should operate through a fast local state update and direct Bible database lookup rather than waiting for an AI model or cloud API.

The operator must be able to navigate scripture smoothly during a live sermon without experiencing unnecessary delays.

### 7. PRESERVE EXISTING LIVE BROADCAST FUNCTIONALITY

While implementing these changes:

- Preserve the current Live Output layout and styling.
- Preserve the existing Bible Picker, translation selection, preview, and Go Live controls.
- Preserve existing AI Bible matching and scripture scoring logic unless a specific modification is required.
- Preserve the existing Suggestions and Key Points workflows.
- Preserve manual and automatic projection modes.
- Ensure the Freeze Display feature does not interfere with AI processing.
- Ensure Bible Picker synchronization does not interfere with manual selection.
- Ensure the reference parser works across all currently supported Bible translations.
- Ensure the application remains responsive during live broadcasting.

### 8. IMPLEMENTATION AND TESTING

Before modifying the code:

1. Inspect the existing codebase and identify the offline model download and execution systems.
2. Identify the Bible Picker reference parsing and matching logic.
3. Identify the Live Output state management and broadcasting workflow.
4. Identify the current Next Verse and Previous Verse implementation.
5. Identify how AI scripture detection updates the live output.

Then implement the changes incrementally.

Test the following scenarios:

- Uploading and assigning a lightweight offline model.
- Confirming that old offline download links and model functions are removed.
- Detecting flexible Bible reference formats and common spelling variations.
- Resolving Psalm 23:3 even when entered as Psalms 23:3.
- Resolving John 3:16 when entered as Jn 3 16 or Jhn 3:16.
- Automatically synchronizing the Bible Picker after AI scripture projection.
- Automatically synchronizing the Bible Picker after manual projection.
- Freezing a scripture display while other content is being prepared.
- Preventing Auto-Live from replacing frozen content.
- Unfreezing and resuming normal projection.
- Navigating rapidly between verses without lag.
- Correctly navigating across chapter boundaries.
- Preserving translation selection during navigation.

Do not implement mock functionality or visual-only changes. All features must work with the actual existing application architecture.

**FINAL OBJECTIVE:** Make Gloryflow more flexible in Bible reference detection, more reliable in live output synchronization, more controllable during church broadcasting, and significantly faster during manual verse navigation, while simplifying offline model management to a user-uploaded and user-assigned system.