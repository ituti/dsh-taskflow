const text = description => ({ type: 'string', description });
const enumeration = (description, values) => ({ ...text(description), enum: values });
const reference = description => ({ description, oneOf: [text(description), { type: 'null' }] });
const fields = {
  title: text('Concrete task title'), instructions: text('Execution requirements'), criteria: text('Completion criteria'),
  complexity: enumeration('Task complexity', ['low', 'medium', 'high']),
  independent: { type: 'boolean', description: 'Whether the item can run independently from its requirements, files, and prior results; medium- or high-complexity items with independent deliverables such as design, entry-point implementation, or end-to-end verification should prefer true. Sharing a project or a sequential dependency does not mean the session must be shared' },
  mode: enumeration('delegate runs independently in a child session; inline runs in the parent session and is automatically saved to the item child session. high with independent=true always delegates; it becomes inline only at the depth limit', ['inline', 'delegate']),
  parentId: reference('Composition ownership: parent task ID, unique full name, or a ref declared in this batch; null means a sibling root item under the main objective. Not execution order: design must not hang under survey merely because it depends on it'),
  dependsOn: { type: 'array', items: text('Dependency task ID or a ref declared in this batch'), description: 'Prerequisites that must complete before execution; order sibling phases with this field, not parentId. Cannot depend on a parent or ancestor completing' },
};

export const tasksSchema = {
  type: 'array', description: 'To-do array, passed directly as an array; each item must include at least title. A ref can be referenced by parentId/dependsOn of tasks in the same batch.',
  items: { type: 'object', additionalProperties: false, properties: {
    ...fields, title: { ...fields.title, required: true }, ref: text('Temporary reference within this batch'),
  } },
};
export const patchSchema = { type: 'object', description: 'Pass only the fields to modify', additionalProperties: false, properties: fields };

// Normalize before defineTool's strict validation, preserving model-facing
// array/object schemas. Only one encoding layer is accepted; never coerce data.
export function normalizeToolArguments(name, args) {
  const field = ['taskflow_plan', 'taskflow_add'].includes(name) ? 'tasks' : name === 'taskflow_update' ? 'patch' : null;
  if (!field || !args || typeof args !== 'object' || Array.isArray(args) || typeof args[field] !== 'string') return args;
  let value;
  try { value = JSON.parse(args[field]); }
  catch { throw new Error(`${field} is not valid JSON; pass the ${field === 'tasks' ? 'task array' : 'modification object'} directly without double-escaping`); }
  if (field === 'tasks' ? !Array.isArray(value) : value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${field} must be a ${field === 'tasks' ? 'task array' : 'modification object'}; nested JSON strings are not accepted`);
  }
  return { ...args, [field]: value };
}
