// What kit.mjs marks init writes: the LICENSE per owner, terms of use, robots.txt AI rules (ai: all adds AI search bots).
const TRAIN = ['GPTBot', 'ClaudeBot', 'Google-Extended', 'Applebot-Extended', 'CCBot', 'Bytespider', 'Meta-ExternalAgent'];
const SEARCH = ['OAI-SearchBot', 'ChatGPT-User', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Perplexity-User'];
export function robots(ai) {
  const bots = ai === 'all' ? [...TRAIN, ...SEARCH] : ai === 'train' ? TRAIN : [];
  return `# AI rules (build marks). A request: honest bots obey it; the firewall rule enforces.\n${bots.map(b => `User-agent: ${b}\nDisallow: /\n`).join('\n')}
User-agent: *\nContent-Signal: search=yes, ai-train=no${ai === 'all' ? ', ai-input=no' : ''}\nAllow: /\n`;
}
const NO_AI = 'or use it to train, fine-tune or evaluate an artificial intelligence or machine learning system';
export function license(m, author, year) {
  const h = m.holder;
  return m.owner === 'self'
    ? `Copyright (c) ${year} ${h}. All rights reserved.\n\nThis software and its source code are proprietary. No permission is given to copy, modify, publish, distribute, sublicense\nor sell any part of it, ${NO_AI}, without the written permission of ${h}.\n`
    : `Made by ${author} for ${h}.\n\nOwnership and use of this software follow the agreements and laws that apply to ${h}. No permission is given to copy,\npublish or distribute it outside ${h}, ${NO_AI}, without the written permission of ${h}.\n`;
}
export const terms = h => `# Terms of use\n\nYou may use this site and app as offered. You may not copy, mirror or republish its code, design or content, scrape it\nwith automated tools, or use any of it to train, fine-tune or evaluate an artificial intelligence or machine learning system,\nwithout the written permission of ${h}. Builds carry marks that show where a copy came from.\n`;

