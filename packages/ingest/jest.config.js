const base = require('../../jest.package')('ingest');

// Fastify's test requests load "cookie" 2, which ships as ES modules only
module.exports = { ...base, transformIgnorePatterns: ['/node_modules/(?!(light-my-request/node_modules/)?cookie/)'] };
