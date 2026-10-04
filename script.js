document.addEventListener("DOMContentLoaded", function () {
  var toggle = document.getElementById("releaseNotesToggle");
  var dropdown = toggle.closest(".dropdown");

  function closeDropdown() {
    dropdown.setAttribute("data-open", "false");
    toggle.setAttribute("aria-expanded", "false");
  }

  function toggleDropdown() {
    var isOpen = dropdown.getAttribute("data-open") === "true";
    dropdown.setAttribute("data-open", isOpen ? "false" : "true");
    toggle.setAttribute("aria-expanded", isOpen ? "false" : "true");
  }

  toggle.addEventListener("click", function (e) {
    e.stopPropagation();
    toggleDropdown();
  });

  // Close when clicking outside, or on Escape
  document.addEventListener("click", function (e) {
    if (!dropdown.contains(e.target)) closeDropdown();
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") closeDropdown();
  });

  // Search box: for now, searches only the Clinician Guide publication.
  // Every Web Help export ships its own search.html, which accepts the query
  // as a URL parameter. noredirect=1 shows the results list instead of
  // auto-jumping to the single best match.
  //
  // TODO: update this path once your real folder name is set, and swap it
  // for a cross-publication search (e.g. Pagefind) later if you want one
  // box to cover all three publications instead of just this one.
  var SEARCH_PUBLICATION_PATH = "supervisor-guide/search.html";

  var searchForm = document.getElementById("searchForm");
  searchForm.addEventListener("submit", function (e) {
    e.preventDefault();
    var query = document.getElementById("siteSearch").value.trim();
    if (!query) return;
    window.location.href =
      SEARCH_PUBLICATION_PATH + "?noredirect=1&q=" + encodeURIComponent(query);
  });
});

// fix for popular searches
document.querySelectorAll('.hero__popular a').forEach(link => {
  link.addEventListener('click', (e) => {
    e.preventDefault();
    const searchTerm = link.textContent.trim();
    window.location.href = `admin-guide/search.html#query=${encodeURIComponent(searchTerm)}`;
  });
});

// dummy support email
const supportLink = document.getElementById('supportLink');
const supportDialog = document.getElementById('supportDialog');

supportLink.addEventListener('click', (e) => {
  e.preventDefault();
  supportDialog.showModal();
});