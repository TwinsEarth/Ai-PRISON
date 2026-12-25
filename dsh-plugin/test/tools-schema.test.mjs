import assert from 'node:assert/strict'
import test from 'node:test'
import { installTools } from '../lib/tools.js'

// `ctx.tools.register(definition)` hands `parameters` to the model API as-is;
// only `defineTool()` compiles the implicit property-map DSL. The API reads the
// root as JSON Schema, where `format` is a keyword that must be a string, so a
// bare property map named `format` fails every session with
//   Invalid schema for function 'ai_prison_versions': at '/format': {...} is not of type "string"
// (2.0.7). These tests pin the plain ToolDefinition contract to a JSON Schema.
const ROOT_KEYWORDS = new Set(['type', 'properties', 'required', 'additionalProperties'])
// The author keys `defineTool()` accepts for one property descriptor; keeping
// descriptors inside this vocabulary means the fallback path still compiles.
const PROPERTY_KEYWORDS = new Set(['type', 'enum', 'const', 'description', 'title', 'default', 'examples'])
const VALUE_TYPES = new Set(['string', 'number', 'integer', 'boolean', 'null', 'array', 'object'])

async function registeredDefinitions() {
  const definitions = []
  const ctx = {
    get: () => undefined,
    inject(deps, callback) {
      if (!deps.includes('tools')) return
      callback({
        tools: { register: (definition) => definitions.push(definition) },
        effect: (fn) => fn(),
      })
    },
  }
  await installTools({ ctx, config: {}, logger: { warn() {}, info() {} } })
  return definitions
}

test('every tool registers object-rooted JSON Schema parameters', async () => {
  const definitions = await registeredDefinitions()
  assert.equal(definitions.length, 10)
  for (const definition of definitions) {
    const schema = definition.parameters
    assert.ok(schema && typeof schema === 'object' && !Array.isArray(schema), `${definition.name}: parameters must be an object`)
    for (const key of Object.keys(schema)) {
      assert.ok(ROOT_KEYWORDS.has(key), `${definition.name}: "${key}" sits at the schema root and is not a JSON Schema root keyword`)
    }
    assert.equal(schema.type, 'object', `${definition.name}: parameters.type must be 'object'`)
    assert.ok(schema.properties && typeof schema.properties === 'object' && !Array.isArray(schema.properties), `${definition.name}: parameters.properties must be an object`)
    for (const [name, property] of Object.entries(schema.properties)) {
      assert.ok(property && typeof property === 'object' && !Array.isArray(property), `${definition.name}.${name}: property schema must be an object`)
      for (const key of Object.keys(property)) {
        assert.ok(PROPERTY_KEYWORDS.has(key), `${definition.name}.${name}: "${key}" is not a defineTool property key`)
      }
      assert.ok(VALUE_TYPES.has(property.type), `${definition.name}.${name}: property schema needs a JSON Schema type`)
      if (property.enum !== undefined) assert.ok(Array.isArray(property.enum) && property.enum.length > 0, `${definition.name}.${name}: enum must be a non-empty array`)
    }
    if (schema.required !== undefined) {
      assert.ok(Array.isArray(schema.required), `${definition.name}: required must be an array of property names`)
      for (const name of schema.required) assert.ok(name in schema.properties, `${definition.name}: required names unknown property ${name}`)
    }
  }
})

test('ai_prison_versions keeps format inside properties, never at the schema root', async () => {
  const definitions = await registeredDefinitions()
  const versions = definitions.find((definition) => definition.name === 'ai_prison_versions')
  const schema = versions.parameters
  assert.equal(schema.type, 'object')
  assert.deepEqual(Object.keys(schema).sort(), ['properties', 'type'])
  assert.equal(Object.hasOwn(schema, 'format'), false, 'a property named format at the schema root is the 2.0.7 bug')
  assert.deepEqual(Object.keys(schema.properties).sort(), ['audience', 'format', 'from', 'to'])
  assert.deepEqual(schema.properties.format, {
    type: 'string',
    enum: ['text', 'json', 'markdown'],
    description: 'text (default) prints the version × audience matrix; json returns the same numbers; markdown is report-ready.',
  })
  assert.deepEqual(schema.properties.audience.enum, ['all', 'user', 'ops', 'dev'])
})

test('tools without parameters advertise an empty object schema', async () => {
  const definitions = await registeredDefinitions()
  for (const name of ['ai_prison_levels', 'ai_prison_watchdog_status']) {
    const definition = definitions.find((entry) => entry.name === name)
    assert.deepEqual(definition.parameters, { type: 'object', properties: {} }, name)
  }
})