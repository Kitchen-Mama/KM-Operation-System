(function (root) {
  'use strict';

  function sections(node) {
    const presentation = node && node.presentation;
    const entries = key => Array.isArray(presentation && presentation[key])
      ? presentation[key].map(entry => ({...entry})) : [];
    return {
      overview: typeof (presentation && presentation.overview) === 'string' ? presentation.overview : '',
      decisions: entries('decisions'),
      state: entries('state'),
      questions: entries('questions')
    };
  }

  const api = Object.freeze({sections});
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.KMNodePresentation = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
