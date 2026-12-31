/*
 * Methstreams - simple watch page.
 *
 * Reads ?id=<match id> from the URL, looks the match up in the ReedStreams
 * schedule feed (primary origin, then fallback), shows its title and live
 * status (countdown / playing time / finished) and loads the available
 * stream servers on demand so the visitor can pick a channel.
 */
(function () {
  "use strict";

  var API_BASES = ["https://reedstreams.pk", "https://reedstreams.st"];
  var REQUEST_TIMEOUT_MS = 8000;
  var REFRESH_MS = 60000;
  var MATCH_LENGTH_MS = 150 * 60 * 1000;
  var TIME_ZONE = "America/New_York";
  var ZONE_LABEL = "ET";

  var titleEl = document.getElementById("matchTitle");
  var statusEl = document.getElementById("matchStatus");
  var frameEl = document.getElementById("playerFrame");
  var placeholderEl = document.getElementById("playerPlaceholder");
  var channelsEl = document.getElementById("channelsList");
  var streamStatusEl = document.getElementById("streamStatus");

  var matchId = readMatchId();
  var match = null;
  var streams = [];
  var streamsTried = false;
  var statusFormatter = null;

  function readMatchId() {
    try {
      return String(new URLSearchParams(window.location.search).get("id") || "").trim();
    } catch (error) {
      return "";
    }
  }

  function text(value) {
    return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  }

  function pad(value) {
    return value < 10 ? "0" + value : String(value);
  }

  function safeEmbedUrl(value) {
    if (typeof value !== "string") return "";
    var url = value.trim();
    return /^https?:\/\//i.test(url) ? url : "";
  }

  /** GET a JSON path from the primary ReedStreams origin, falling back to the secondary. */
  function fetchJson(path) {
    var index = 0;
    function attempt() {
      var base = API_BASES[index];
      if (!base) return Promise.reject(new Error("All API origins failed"));
      var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
      var timer = controller
        ? window.setTimeout(function () {
            controller.abort();
          }, REQUEST_TIMEOUT_MS)
        : null;
      return fetch(base + path, {
        method: "GET",
        mode: "cors",
        cache: "no-store",
        headers: { Accept: "application/json" },
        signal: controller ? controller.signal : undefined
      })
        .then(function (response) {
          if (timer) window.clearTimeout(timer);
          if (!response.ok) throw new Error("HTTP " + response.status);
          return response.json();
        })
        .catch(function (error) {
          if (timer) window.clearTimeout(timer);
          index += 1;
          if (API_BASES[index]) return attempt();
          throw error;
        });
    }
    return attempt();
  }

  function loadMatches() {
    return fetchJson("/api/matches/all").then(function (data) {
      return Array.isArray(data) ? data : [];
    });
  }

  function findMatch(list, id) {
    for (var i = 0; i < list.length; i += 1) {
      if (list[i] && typeof list[i] === "object" && list[i].id === id) return list[i];
    }
    return null;
  }

  // -------------------------------------------------------------------------
  // Status line: upcoming countdown -> live playing time -> finished
  // -------------------------------------------------------------------------
  function formatKickoff(ts) {
    try {
      if (!statusFormatter) {
        statusFormatter = new Intl.DateTimeFormat("en-US", {
          timeZone: TIME_ZONE,
          hour: "numeric",
          minute: "2-digit"
        });
      }
      return statusFormatter.format(new Date(ts)) + " " + ZONE_LABEL;
    } catch (error) {
      return "";
    }
  }

  function formatCountdown(remainingMs) {
    var total = Math.max(0, Math.floor(remainingMs / 1000));
    var hours = Math.floor(total / 3600);
    var minutes = Math.floor((total % 3600) / 60);
    var seconds = total % 60;
    if (hours > 0) return hours + "h " + pad(minutes) + "m " + pad(seconds) + "s";
    if (minutes > 0) return minutes + "m " + pad(seconds) + "s";
    return seconds + "s";
  }

  /** Feed playing time for a live match (e.g. "5:12 - 2nd"), or "" when the feed has none yet. */
  function livePlayingTime(value) {
    var scores = value && value.scores && typeof value.scores === "object" ? value.scores : null;
    if (!scores) return "";
    var status = text(scores.status);
    if (status && !/^(scheduled|final|finished|ft|full[- ]?time|tbd|tba|postponed|cancel+ed|delayed)$/i.test(status)) {
      if (!/^\d{1,2}\/\d{1,2}\b/.test(status)) return status;
    }
    var clock = text(scores.clock);
    if (clock && !/^0(:00(\.\d+)?|\.\d+|'|'')?$/.test(clock)) return clock;
    return "";
  }

  function setStatus(state, message, withDot) {
    if (!statusEl) return;
    statusEl.textContent = "";
    statusEl.className = "wt-status-line" + (state ? " is-" + state : "");
    if (withDot) {
      var dot = document.createElement("span");
      dot.className = "wt-dot";
      dot.setAttribute("aria-hidden", "true");
      statusEl.appendChild(dot);
    }
    statusEl.appendChild(document.createTextNode(message));
  }

  function updateStatus() {
    if (!match) return;
    var now = Date.now();
    var start = Number(match.date) || 0;
    var end = Number(match.ends_at) || start + MATCH_LENGTH_MS;

    if (end > 0 && now >= end) {
      setStatus("finished", "Finished", false);
      return;
    }
    if (start > 0 && now >= start) {
      var playing = livePlayingTime(match);
      setStatus("live", "LIVE" + (playing ? " \u00B7 " + playing : ""), true);
      return;
    }
    if (start > 0) {
      var kickoff = formatKickoff(start);
      setStatus("upcoming", "Starts in " + formatCountdown(start - now) + (kickoff ? " \u00B7 " + kickoff : ""), false);
      return;
    }
    setStatus("", "", false);
  }

  // -------------------------------------------------------------------------
  // Streams
  // -------------------------------------------------------------------------
  function setPlaceholder(message) {
    if (!placeholderEl) return;
    placeholderEl.textContent = message;
    placeholderEl.hidden = false;
  }

  function showStream(index) {
    var stream = streams[index];
    if (!stream || !frameEl) return;
    if (placeholderEl) placeholderEl.hidden = true;
    frameEl.setAttribute("referrerpolicy", stream.referrerPolicy || "no-referrer-when-downgrade");
    frameEl.src = stream.embedUrl;

    var buttons = channelsEl ? channelsEl.querySelectorAll("button") : [];
    Array.prototype.forEach.call(buttons, function (button, i) {
      var active = i === index;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    });
    if (streamStatusEl) streamStatusEl.textContent = "Loaded " + stream.label;
  }

  function renderChannels(list) {
    if (!channelsEl) return;
    channelsEl.textContent = "";
    list.forEach(function (stream, index) {
      var button = document.createElement("button");
      button.type = "button";
      button.textContent = stream.label;
      button.setAttribute("aria-pressed", "false");
      button.addEventListener("click", function () {
        showStream(index);
      });
      channelsEl.appendChild(button);
    });
  }

  function streamLabel(stream, index) {
    var quality = text(stream.quality);
    if (!quality && stream.hd) quality = "HD";
    var name =
      text(stream.displayLabel) ||
      text(stream.sourceName) ||
      text(stream.language) ||
      "Channel " + (index + 1);
    if (quality && name.toLowerCase().indexOf(quality.toLowerCase()) === -1) {
      name += " " + quality;
    }
    return name;
  }

  function normalizeStreams(data) {
    if (!data) return [];
    if (Array.isArray(data)) return data;
    if (Array.isArray(data.streams) && data.streams.length) return data.streams;
    var main = Array.isArray(data.mainStreams) ? data.mainStreams : [];
    var extra = Array.isArray(data.extraStreams) ? data.extraStreams : [];
    return main.concat(extra);
  }

  function collectStreams(sources) {
    var sourcesList = Array.isArray(sources) ? sources.filter(function (source) {
      return source && typeof source === "object";
    }) : [];
    if (!sourcesList.length) {
      setPlaceholder("Stream not available yet.");
      if (streamStatusEl) streamStatusEl.textContent = "No streaming sources available.";
      return Promise.resolve();
    }

    streamsTried = true;
    setPlaceholder("Loading stream\u2026");
    if (streamStatusEl) streamStatusEl.textContent = "Loading channels\u2026";

    var requests = sourcesList.map(function (source) {
      var sourceKey = text(String(source.source || ""));
      var streamId = text(String(source.id || ""));
      if (!sourceKey || !streamId) return Promise.resolve(null);
      return fetchJson("/api/stream/" + encodeURIComponent(sourceKey) + "/" + encodeURIComponent(streamId)).catch(function () {
        return null;
      });
    });

    return Promise.all(requests).then(function (results) {
      var collected = [];
      var seen = Object.create(null);
      var defaults = [];

      results.forEach(function (data) {
        if (!data || typeof data !== "object" || Array.isArray(data)) return;
        var defaultKey = text(data.defaultStreamIdentity);
        if (defaultKey) defaults.push(defaultKey);

        normalizeStreams(data).forEach(function (item) {
          if (!item || typeof item !== "object") return;
          var url = safeEmbedUrl(item.embedUrl);
          if (!url) return;
          var key = text(item.identityKey) || url;
          if (seen[key] || seen["url:" + url]) return;
          seen[key] = true;
          seen["url:" + url] = true;
          collected.push({
            embedUrl: url,
            identityKey: key,
            label: streamLabel(item, collected.length),
            referrerPolicy: text(item.referrerPolicy) || "no-referrer-when-downgrade"
          });
        });
      });

      if (!collected.length) {
        // Fall back to the embed URLs already present on each source in the feed.
        var seenFallback = Object.create(null);
        sourcesList.forEach(function (source) {
          var url = safeEmbedUrl(source.embedUrl);
          if (!url || seenFallback[url]) return;
          seenFallback[url] = true;
          collected.push({
            embedUrl: url,
            identityKey: "",
            label: text(source.name) || "Channel " + (collected.length + 1),
            referrerPolicy: text(source.referrerPolicy) || "no-referrer-when-downgrade"
          });
        });
      }

      if (!collected.length) {
        setPlaceholder("No stream available.");
        if (streamStatusEl) streamStatusEl.textContent = "No streaming channels available.";
        return;
      }

      streams = collected;
      renderChannels(streams);

      var initial = 0;
      for (var i = 0; i < streams.length; i += 1) {
        if (streams[i].identityKey && defaults.indexOf(streams[i].identityKey) !== -1) {
          initial = i;
          break;
        }
      }
      showStream(initial);
    });
  }

  function showFatal(title, message) {
    if (titleEl) titleEl.textContent = title;
    setStatus("", message, false);
    setPlaceholder("No stream to play.");
    if (streamStatusEl) streamStatusEl.textContent = "";
  }

  /** Keeps the live playing time / kickoff fresh while the page stays open. */
  function refreshMatch() {
    if (document.hidden || !matchId || !match) return;
    loadMatches()
      .then(function (list) {
        var next = findMatch(list, matchId);
        if (!next) return; // match rolled out of the feed: keep what we already have
        match = next;
        updateStatus();
        if (!streamsTried && !streams.length && Array.isArray(match.sources) && match.sources.length) {
          collectStreams(match.sources);
        }
      })
      .catch(function () {
        /* offline / feed down: keep the current state and player */
      });
  }

  function start() {
    if (!matchId) {
      showFatal("No match selected", "No match ID was provided in the link.");
      return;
    }

    loadMatches()
      .then(function (list) {
        var found = findMatch(list, matchId);
        if (!found) {
          showFatal("Match not found", "This match is not available right now. It may have ended or the link is incorrect.");
          return;
        }

        match = found;
        var title = text(String(match.title || "")) || "Match";
        if (titleEl) titleEl.textContent = title;
        document.title = title + " | Methstreams";

        updateStatus();
        window.setInterval(updateStatus, 1000);
        window.setInterval(refreshMatch, REFRESH_MS);
        document.addEventListener("visibilitychange", function () {
          if (!document.hidden) {
            updateStatus();
            refreshMatch();
          }
        });

        collectStreams(match.sources);
      })
      .catch(function () {
        showFatal("Unable to load match", "Could not reach the match feed. Please try again in a moment.");
      });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
