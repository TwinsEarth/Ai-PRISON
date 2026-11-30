/**
 * Minimal synchronous React for exercising the panel's component bodies in
 * node:test.
 *
 * The panel is ~700 lines of React components. Without a renderer every
 * component body reads as "uncovered" even though the guards, slicing and
 * status derivation inside are real code. This stub keeps hook state per
 * (component, hook index) so a test can pre-seed what a component would have
 * fetched (e.g. the watchdog snapshot) and then walk the element tree the way
 * a renderer would, calling every function component it meets.
 */
export function makeReact({ seed = {}, runEffects = false } = {}) {
  const slots = new Map(Object.entries(seed))
  let cursor = null
  const key = (name, index) => `${name}#${index}`
  const disposers = []
  const React = {
    createElement: (type, props, ...children) => ({ type, props: { ...(props || {}), children: children.length <= 1 ? children[0] : children } }),
    useState(initial) {
      const [name, index] = cursor
      const k = key(name, index)
      cursor[1] += 1
      if (!slots.has(k)) slots.set(k, typeof initial === 'function' ? initial() : initial)
      return [slots.get(k), (next) => slots.set(k, typeof next === 'function' ? next(slots.get(k)) : next)]
    },
    useRef(initial) {
      const [name, index] = cursor
      const k = key(name, index)
      cursor[1] += 1
      if (!slots.has(k)) slots.set(k, { current: initial })
      return slots.get(k)
    },
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    // With runEffects the effect body fires synchronously so the panel's
    // initial load()/fetchVersions()/pollers actually execute; disposers are
    // kept for an explicit unmount.
    useEffect: (fn) => {
      if (!runEffects) return
      const dispose = fn()
      if (typeof dispose === 'function') disposers.push(dispose)
    },
  }
  return {
    React,
    /** Pre-seed hook slot `index` of component `name` (the value useState would return). */
    seedState: (name, index, value) => slots.set(key(name, index), value),
    /** Read a hook slot back (what useState would hand the component now). */
    stateOf: (name, index) => slots.get(key(name, index)),
    /** Render one component synchronously. */
    renderComponent: (component, props) => {
      cursor = [component.name, 0]
      return component(props)
    },
    /** Unmount: run every effect disposer captured so far. */
    dispose: () => { for (const dispose of disposers.splice(0)) dispose() },
  }
}

/** Flatten React children (arrays, null, false, text) into a node list. */
export function childrenOf(node) {
  const children = node && node.props ? node.props.children : undefined
  if (children === undefined || children === null || children === false || children === true) return []
  return (Array.isArray(children) ? children : [children]).flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false && child !== true)
}

/**
 * Depth-first walk: calls every function component (so its branches run) and
 * records tag names, component names and text leaves.
 */
export function walk(node, visited = { tags: [], texts: [], components: [] }, depth = 0) {
  if (depth > 60) return visited
  if (node === null || node === undefined || node === false || node === true) return visited
  if (typeof node === 'string' || typeof node === 'number') {
    visited.texts.push(String(node))
    return visited
  }
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visited, depth + 1)
    return visited
  }
  if (typeof node === 'object') {
    if (typeof node.type === 'function') {
      visited.components.push(node.type.name)
      return walk(React_current.renderComponent(node.type, node.props), visited, depth + 1)
    }
    visited.tags.push(String(node.type))
    for (const child of childrenOf(node)) walk(child, visited, depth + 1)
    return visited
  }
  return visited
}

// walk() needs the harness instance that owns the hook cursor; set via use().
let React_current = { renderComponent: (c, p) => c(p) }

/** Bind walk() to a harness so nested function components share its hook slots. */
export function use(harness) {
  React_current = harness
  return harness
}

export const textOf = (node) => walk(node).texts.join(' ')
