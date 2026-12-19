/**
 * GramMate — Smart Grammar & Spell Checker Logic
 */

// --- Configuration & State ---
const API_URL = "https://api.languagetool.org/v2/check";
const CHAR_LIMIT = 1500;
let currentMatches = [];
let isChecking = false;

// --- DOM Elements ---
const editor = document.getElementById("editableEditor");
const checkBtn = document.getElementById("checkButton");
const copyBtn = document.getElementById("copyButton");
const clearBtn = document.getElementById("clearButton");
const secondaryClearBtn = document.getElementById("clearBtn"); // Toolbar clear
const pasteBtn = document.getElementById("pasteBtn");
const sampleBtn = document.getElementById("sampleBtn");
const langSelect = document.getElementById("languageSelect");

const totalCounter = document.getElementById("total-counter");
const wordCounter = document.getElementById("word-counter");
const readingTime = document.getElementById("reading-time");
const charProgressBar = document.getElementById("charProgressBar");

const suggestionsPanel = document.getElementById("suggestionsPanel");
const suggestionsList = document.getElementById("suggestionsList");
const issuesCountBadge = document.getElementById("issuesCountBadge");
const dismissPanelBtn = document.getElementById("dismissPanelBtn");
const correctAllBtn = document.getElementById("correctAllButton");

const tooltip = document.getElementById("errorTooltip");
const tooltipCategory = document.getElementById("tooltipCategory");
const tooltipMessage = document.getElementById("tooltipMessage");
const tooltipReplacements = document.getElementById("tooltipReplacements");
const tooltipClose = document.getElementById("tooltipClose");

const toastContainer = document.getElementById("toastContainer");

// --- Initialization ---
function init() {
  attachEventListeners();
  updateMetrics();
  // Focus editor on load
  editor.focus();
}

// --- Event Listeners ---
function attachEventListeners() {
  // Core Actions
  checkBtn.addEventListener("click", handleCheckAction);
  copyBtn.addEventListener("click", copyToClipboard);
  [clearBtn, secondaryClearBtn].forEach(btn => btn.addEventListener("click", clearEditor));
  pasteBtn.addEventListener("click", pasteFromClipboard);
  sampleBtn.addEventListener("click", loadSampleText);
  dismissPanelBtn.addEventListener("click", hideSuggestionsPanel);
  correctAllBtn.addEventListener("click", applyAllCorrections);

  // Editor Input
  editor.addEventListener("input", () => {
    updateMetrics();
    // Clear highlights if user starts typing after a check
    if (currentMatches.length > 0) {
      removeHighlights();
    }
  });

  // Tooltip Interaction
  tooltipClose.addEventListener("click", hideTooltip);
  document.addEventListener("click", (e) => {
    if (!tooltip.contains(e.target) && !e.target.classList.contains('error-highlight')) {
      hideTooltip();
    }
  });

  // Handle clicking on highlighted errors
  editor.addEventListener("click", handleHighlightClick);
}

// --- Core Logic: Grammar Check ---
async function handleCheckAction() {
  const text = editor.innerText.trim();
  
  if (!text) {
    showToast("Please enter some text first.", "info");
    return;
  }

  if (isChecking) return;

  setLoadingState(true);
  hideSuggestionsPanel();
  hideTooltip();

  console.log("GramMate: Initiating check for text:", text.substring(0, 50) + "...");

  try {
    const lang = langSelect.value;
    
    // Check if running from file system
    if (window.location.protocol === 'file:') {
      console.warn("GramMate: Running from file:// protocol. Some browsers may block API requests due to CORS.");
    }

    // LanguageTool API expects form-encoded data
    const params = new URLSearchParams();
    params.append('text', text);
    params.append('language', lang);

    const response = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: params.toString()
    });

    if (!response.ok) {
      const errorData = await response.text();
      console.error("GramMate: API responded with error:", response.status, errorData);
      throw new Error(`API error: ${response.status}`);
    }

    const data = await response.json();
    console.log("GramMate: API check successful. Matches found:", data.matches?.length || 0);
    currentMatches = data.matches || [];

    if (currentMatches.length === 0) {
      showToast("Great job! No errors found.", "success");
      removeHighlights();
    } else {
      renderErrors(text, currentMatches);
      showSuggestionsPanel(currentMatches);
      showToast(`Found ${currentMatches.length} suggestion${currentMatches.length > 1 ? 's' : ''}.`, "info");
    }
  } catch (error) {
    console.error("GramMate: Detailed Error:", error);
    
    let userMessage = "Connection failed. Please check your internet or browser settings.";
    if (error.message.includes("API error")) {
      userMessage = "The grammar engine returned an error. Please try again later.";
    } else if (window.location.protocol === 'file:') {
      userMessage = "Security error: Please try opening this file through a local server (e.g., Live Server).";
    }

    showToast(userMessage, "error");
  } finally {
    setLoadingState(false);
  }
}

function renderErrors(originalText, matches) {
  // Sort matches backwards so we don't mess up offsets as we inject spans
  const sortedMatches = [...matches].sort((a, b) => b.offset - a.offset);
  
  let html = originalText;

  for (const match of sortedMatches) {
    const start = match.offset;
    const end = match.offset + match.length;
    const errorText = originalText.substring(start, end);
    
    // Determine category class
    let categoryClass = "error-grammar";
    if (match.rule.issueType === "misspelling") categoryClass = "error-spelling";
    if (match.rule.issueType === "style") categoryClass = "error-style";

    const span = `<span class="error-highlight ${categoryClass}" data-index="${matches.indexOf(match)}">${errorText}</span>`;
    
    html = html.substring(0, start) + span + html.substring(end);
  }

  // Use innerHTML but be careful with sanitization if this was a production app
  // For this prototype, we're replacing the content
  editor.innerHTML = html.replace(/\n/g, '<br>');
}

function handleHighlightClick(e) {
  if (e.target.classList.contains('error-highlight')) {
    const index = parseInt(e.target.dataset.index);
    const match = currentMatches[index];
    if (match) {
      showTooltip(e.target, match, index);
    }
  }
}

// --- UI: Tooltip ---
function showTooltip(targetElement, match, index) {
  const rect = targetElement.getBoundingClientRect();
  
  // Set content
  tooltipCategory.innerText = match.rule.issueType || "Grammar";
  tooltipCategory.className = `badge badge-sm badge-${match.rule.issueType === 'misspelling' ? 'spelling' : (match.rule.issueType === 'style' ? 'style' : 'grammar')}`;
  tooltipMessage.innerText = match.message;
  
  // Clear and add replacements
  tooltipReplacements.innerHTML = "";
  const suggestions = match.replacements.slice(0, 3); // Max 3 for tooltip
  
  if (suggestions.length > 0) {
    suggestions.forEach(rep => {
      const chip = document.createElement("button");
      chip.className = "replacement-chip";
      chip.innerText = rep.value;
      chip.onclick = () => applyCorrection(index, rep.value);
      tooltipReplacements.appendChild(chip);
    });
  } else {
    tooltipReplacements.innerHTML = '<span style="font-size: 12px; color: var(--text-muted);">No automatic fix available</span>';
  }

  // Position tooltip
  tooltip.style.display = "block";
  
  // Give a small delay to allow display:block to take effect for height calculation if needed
  setTimeout(() => {
    const tooltipRect = tooltip.getBoundingClientRect();
    let top = rect.top + window.scrollY - tooltipRect.height - 12;
    let left = rect.left + window.scrollX + (rect.width / 2) - (tooltipRect.width / 2);

    // Boundary checks
    if (top < 0) top = rect.bottom + window.scrollY + 12;
    if (left < 10) left = 10;
    if (left + tooltipRect.width > window.innerWidth - 10) left = window.innerWidth - tooltipRect.width - 10;

    tooltip.style.top = `${top}px`;
    tooltip.style.left = `${left}px`;
    tooltip.classList.add("show");
  }, 10);
}

function hideTooltip() {
  tooltip.classList.remove("show");
  setTimeout(() => {
    if (!tooltip.classList.contains("show")) {
      tooltip.style.display = "none";
    }
  }, 150);
}

// --- UI: Suggestions Panel ---
function showSuggestionsPanel(matches) {
  suggestionsList.innerHTML = "";
  issuesCountBadge.innerText = `${matches.length} Issue${matches.length > 1 ? 's' : ''}`;
  
  matches.forEach((match, index) => {
    const card = document.createElement("div");
    card.className = "suggestion-card";
    
    const errorText = editor.innerText.substring(match.offset, match.offset + match.length);
    const replacement = match.replacements[0]?.value || "";
    
    let badgeType = "grammar";
    if (match.rule.issueType === "misspelling") badgeType = "spelling";
    if (match.rule.issueType === "style") badgeType = "style";

    card.innerHTML = `
      <div class="suggestion-content">
        <div class="suggestion-badges">
          <span class="badge badge-${badgeType}">${match.rule.issueType || 'Grammar'}</span>
        </div>
        <div class="suggestion-diff">
          <span class="diff-wrong">${errorText}</span>
          <span class="diff-arrow">→</span>
          <span class="diff-right">${replacement || '???'}</span>
        </div>
        <p class="suggestion-desc">${match.message}</p>
      </div>
      <div class="suggestion-actions">
        ${replacement ? `<button class="apply-btn" onclick="applyCorrection(${index}, '${replacement.replace(/'/g, "\\'")}')">Apply</button>` : ''}
      </div>
    `;
    suggestionsList.appendChild(card);
  });

  suggestionsPanel.style.display = "block";
  correctAllBtn.style.display = matches.some(m => m.replacements.length > 0) ? "inline-flex" : "none";
}

function hideSuggestionsPanel() {
  suggestionsPanel.style.display = "none";
  correctAllBtn.style.display = "none";
}

// --- UI: Corrections Logic ---
function applyCorrection(matchIndex, replacement) {
  const text = editor.innerText;
  const match = currentMatches[matchIndex];
  
  if (!match) return;

  const newText = text.substring(0, match.offset) + replacement + text.substring(match.offset + match.length);
  editor.innerText = newText;
  
  hideTooltip();
  
  // Re-check or just update local state? 
  // For better UX, we'll re-check implicitly by clearing highlights and updating counters
  currentMatches = [];
  removeHighlights();
  updateMetrics();
  hideSuggestionsPanel();
  
  showToast("Correction applied.", "success");
}

function applyAllCorrections() {
  let text = editor.innerText;
  // Sort reverse to apply without shifting offsets
  const sortedMatches = [...currentMatches].sort((a, b) => b.offset - a.offset);
  
  let count = 0;
  for (const match of sortedMatches) {
    if (match.replacements && match.replacements.length > 0) {
      const rep = match.replacements[0].value;
      text = text.substring(0, match.offset) + rep + text.substring(match.offset + match.length);
      count++;
    }
  }

  editor.innerText = text;
  currentMatches = [];
  removeHighlights();
  updateMetrics();
  hideSuggestionsPanel();
  
  showToast(`Applied ${count} corrections automatically.`, "success");
}

// --- Helper Functions ---
function updateMetrics() {
  const text = editor.innerText || "";
  const charCount = text.length;
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  
  totalCounter.innerText = charCount;
  wordCounter.innerText = words;
  
  // Reading time (Avg 200 wpm)
  const minutes = Math.ceil(words / 200);
  readingTime.innerText = `${minutes}m`;

  // Progress bar
  const percent = Math.min((charCount / CHAR_LIMIT) * 100, 100);
  charProgressBar.style.width = `${percent}%`;
  
  charProgressBar.classList.remove("warn", "danger");
  if (percent > 90) charProgressBar.classList.add("danger");
  else if (percent > 75) charProgressBar.classList.add("warn");
}

function removeHighlights() {
  // Simplest way to remove spans while keeping text
  const text = editor.innerText;
  editor.innerText = text;
  currentMatches = [];
}

function setLoadingState(loading) {
  isChecking = loading;
  if (loading) {
    checkBtn.classList.add("is-loading");
    checkBtn.querySelector(".btn-text").innerText = "Checking...";
    checkBtn.disabled = true;
  } else {
    checkBtn.classList.remove("is-loading");
    checkBtn.querySelector(".btn-text").innerText = "Check Text";
    checkBtn.disabled = false;
  }
}

function clearEditor() {
  editor.innerHTML = "";
  removeHighlights();
  updateMetrics();
  hideSuggestionsPanel();
  hideTooltip();
  editor.focus();
}

function loadSampleText() {
  const sample = "He go to school yesterday and have bad speling. This sentences has a error in it.";
  editor.innerText = sample;
  updateMetrics();
  removeHighlights();
  hideSuggestionsPanel();
  showToast("Sample text loaded.", "info");
}

async function pasteFromClipboard() {
  try {
    const text = await navigator.clipboard.readText();
    if (text) {
      editor.innerText = text;
      updateMetrics();
      showToast("Text pasted from clipboard.", "info");
    }
  } catch (err) {
    showToast("Clipboard access denied.", "error");
  }
}

function copyToClipboard() {
  const text = editor.innerText;
  if (!text) return;

  navigator.clipboard.writeText(text).then(() => {
    showToast("Text copied to clipboard!", "success");
  }).catch(() => {
    showToast("Failed to copy text.", "error");
  });
}

function showToast(message, type = "info") {
  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  
  let icon = "";
  if (type === "success") icon = "✓";
  if (type === "error") icon = "✕";
  if (type === "info") icon = "ℹ";

  toast.innerHTML = `<span>${icon}</span> <span>${message}</span>`;
  toastContainer.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateY(10px)";
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

// Start the app
init();
