/**
 * Zoth Bounty shareable view links (pure, no DOM).
 *
 * Encodes the board filter into a shareable query string (?view=) and
 * parses it back with a strict allowlist. Prefill only — pure client-side
 * view state, never touches the network.
 *
 * UMD: works as window.BountyShare in the browser and as a CommonJS module
 * under node for unit tests.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.BountyShare = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VIEWS = ['all', 'pending', 'ongoing', 'completed', 'possible', 'comms'];

  function parseBountyView(search) {
    var p;
    try {
      p = new URLSearchParams(search || '');
    } catch (e) {
      return null;
    }
    if (!p.has('view')) return null;
    var v = p.get('view');
    return VIEWS.indexOf(v) >= 0 ? { view: v } : null;
  }

  function buildBountyQuery(view) {
    if (VIEWS.indexOf(view) === 0) return '';
    if (VIEWS.indexOf(view) < 0) return '';
    return '?view=' + view;
  }

  return {
    VIEWS: VIEWS,
    parseBountyView: parseBountyView,
    buildBountyQuery: buildBountyQuery
  };
}));
