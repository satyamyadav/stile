/** Jest settings shared by every package */
const path = require('path');

module.exports = (name) => ({
  displayName: name,
  rootDir: path.join(__dirname, 'packages', name),
  testEnvironment: 'node',
  transform: { '^.+\\.[tj]s$': ['@swc/jest', { jsc: { target: 'es2022', parser: { syntax: 'typescript' } } }] },
  moduleFileExtensions: ['ts', 'js', 'json'],
  moduleNameMapper: { '^@stile/(.*)$': path.join(__dirname, 'packages/$1/src/index.ts') },
  testMatch: ['**/*.spec.ts'],
  testPathIgnorePatterns: ['/node_modules/', '/fixtures/'],
});
