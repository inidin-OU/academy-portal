/**
 * How one route becomes an operation of the OpenAPI document: its contract, the MCP tool or the documented portal
 * operation behind it, and the component schemas they register. The steps run in a fixed order, because each
 * schema is numbered by when it is first registered.
 */
import type { RouteOptions } from "fastify";
import { z } from "zod";
import { TOOLS, type ToolSpec } from "../mcp/tools.js";
import { integrationOperations } from "../../openapi.js";
import { integrationExamples } from "./examples.js";

/** A route's versioned integration contract, set with documented(). */
export type Contract = {
  summary: string;
  body?: z.ZodType;
  query?: z.ZodObject;
  response?: z.ZodType;
  security?: object[];
  contentType?: string;
  status?: number;
};

const convertSchema = (value: z.ZodType, io: "input" | "output") =>
  z.toJSONSchema(value, { io, unrepresentable: "any" });
type JsonSchema = ReturnType<typeof convertSchema>;
/** Registers a zod schema as a numbered component (once per schema and direction) and returns its JSON Schema. */
export type SchemaOf = (value: z.ZodType, io?: "input" | "output") => JsonSchema;

/** The component schemas of one document and the function that registers them. */
export function schemaRegistry() {
  const schemas: Record<string, JsonSchema> = {};
  const cache = new WeakMap<z.ZodType, Partial<Record<"input" | "output", JsonSchema>>>();
  const schema: SchemaOf = (value, io = "input") => {
    const known = cache.get(value)?.[io];
    if (known) return known;
    const name = "Contract" + (Object.keys(schemas).length + 1);
    const { $schema, ...json } = convertSchema(value, io);
    // Recursive zod schemas contain root-relative refs. Once embedded in OpenAPI,
    // those must resolve to the registered component rather than the document root.
    const relocate = (node: unknown): void => {
      if (!node || typeof node !== "object") return;
      for (const [key, child] of Object.entries(node)) {
        if ((key === "$ref" || key === "$dynamicRef") && typeof child === "string" && child.startsWith("#"))
          (node as Record<string, unknown>)[key] = "#/components/schemas/" + name + child.slice(1);
        else relocate(child);
      }
    };
    relocate(json);
    schemas[name] = json;
    cache.set(value, { ...cache.get(value), [io]: json });
    return json;
  };
  return { schema, schemas };
}

/** What is known about one method of one route, gathered in this order. */
interface RouteFacts {
  path: string;
  /** The method as the route names it (upper case). */
  m: string;
  method: string;
  contract: Contract | undefined;
  legacy: (typeof integrationOperations)[number] | undefined;
  tool: ToolSpec | undefined;
  params: string[];
  input: JsonSchema | null;
  properties: Record<string, object>;
  example: (typeof integrationExamples)[string] | undefined;
}

/** The path parameters, then the contract's query parameters, else the tool's. */
function parametersOf(schema: SchemaOf, { contract, tool, params, input, properties }: RouteFacts) {
  const parameters: object[] = params.map((name) => ({
    name,
    in: "path",
    required: true,
    schema: properties[name] ?? { type: "string" },
  }));
  const queries = contract?.query ? schema(contract.query) : null;
  for (const [name, s] of Object.entries(queries?.properties ?? {}))
    parameters.push({ name, in: "query", required: queries?.required?.includes(name) ?? false, schema: s });
  for (const name of contract?.query ? [] : (tool?.query ?? []))
    parameters.push({
      name,
      in: "query",
      required: input?.required?.includes(name) ?? false,
      schema: properties[name] ?? {},
    });
  return parameters;
}

/** An example the API would refuse, or never answer, is a fault in the documentation: fail early. */
function checkExample({ contract, example }: RouteFacts) {
  if (contract && example) {
    if (example.body !== undefined && contract.body) contract.body.parse(example.body);
    if (contract.response) contract.response.parse(example.response);
  }
}

/** A tool's body: its input fields that are neither path nor query parameters. */
function toolBodyOf(tool: ToolSpec, { params, input, properties }: RouteFacts): object | undefined {
  const bodyKeys = Object.keys(properties).filter((k) => !params.includes(k) && !tool.query?.includes(k));
  if (bodyKeys.length)
    return {
      required: true,
      content: {
        "application/json": {
          schema: {
            type: "object",
            properties: Object.fromEntries(bodyKeys.map((k) => [k, properties[k]])),
            required: input?.required?.filter((k) => bodyKeys.includes(k)) ?? [],
          },
        },
      },
    };
  return undefined;
}

/** The request body: the contract's, the documented portal operation's, or the tool's. */
function requestBodyOf(schema: SchemaOf, facts: RouteFacts): object | undefined {
  const { contract, legacy, tool, m, example } = facts;
  let requestBody: object | undefined;
  if (contract?.body)
    requestBody = {
      required: true,
      content: {
        [contract.contentType ?? "application/json"]: {
          schema: schema(contract.body),
          ...(example?.body !== undefined ? { example: example.body } : {}),
        },
      },
    };
  else if (legacy?.body)
    requestBody = { required: true, content: { "application/json": { schema: schema(legacy.body) } } };
  else if (tool && !["GET", "DELETE"].includes(m) && !tool.rawBody) {
    requestBody = toolBodyOf(tool, facts);
  } else if (tool?.rawBody)
    requestBody = { required: true, content: { [tool.rawBody.contentType]: { schema: { type: "string" } } } };
  return requestBody;
}

/** What the operation says about itself and the rules that apply to it. */
function descriptionOf({ contract, legacy, tool }: RouteFacts) {
  return legacy
    ? `${legacy.permission ? "Requires " + legacy.permission + ". " : ""}Existing portal permissions apply; machine tokens are accepted only where explicitly scoped. Responses without schemas are not yet typed.`
    : (tool?.description ??
        (contract
          ? "Versioned integration contract."
          : "Portal API: existing authentication and role rules apply. A machine token is not accepted unless explicitly documented. This inventory does not add a request/response contract to this route."));
}

/**
 * Missing a route preHandler does not mean anonymous: some handlers authenticate
 * inline (OAuth, SCIM, signed webhooks). Do not invent security metadata for them.
 */
function securityOf({ contract, legacy }: RouteFacts) {
  return contract?.security
    ? { security: contract.security }
    : legacy
      ? { security: [{ session: [] }] }
      : {
          "x-authentication":
            "See the route's existing authentication contract; the inventory does not grant anonymous access",
        };
}

/** The success answer (with the contract's schema and example) and the shared error answer. */
function responsesOf(schema: SchemaOf, { contract, legacy, example }: RouteFacts) {
  return {
    [String(contract?.status ?? (legacy?.created ? 201 : 200))]: {
      description: "Success",
      ...(contract?.response
        ? {
            content: {
              "application/json": {
                schema: schema(contract.response, "output"),
                ...(example ? { example: example.response } : {}),
              },
            },
          }
        : {}),
    },
    default: {
      description: "Error; error and message identify the reason",
      content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorV1" } } },
    },
  };
}

/** One method of a route as an OpenAPI operation; registers the schemas it uses. */
export function describeOperation(schema: SchemaOf, route: RouteOptions, path: string, m: string) {
  const method = m.toLowerCase();
  const contract = route.config?.integrationContract;
  const legacy = integrationOperations.find((op) => op.path === path && op.method === method);
  const tool = [...TOOLS.values()].find((t) => t.path === path && t.method === m && !t.local);
  const params = [...path.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]!);
  const input = tool ? schema(tool.input) : null;
  const properties = (input?.properties ?? {}) as Record<string, object>;
  const example = integrationExamples[m + " " + path];
  const facts: RouteFacts = { path, m, method, contract, legacy, tool, params, input, properties, example };
  const parameters = parametersOf(schema, facts);
  checkExample(facts);
  const requestBody = requestBodyOf(schema, facts);
  const description = descriptionOf(facts);
  const security = securityOf(facts);
  const responses = responsesOf(schema, facts);
  return {
    operationId: method + "_" + path.replace(/[^a-zA-Z0-9]/g, "_"),
    summary: contract?.summary ?? legacy?.summary ?? tool?.title ?? m + " " + path,
    description,
    tags: [legacy?.tag ?? (contract ? "Integrations" : "Portal")],
    ...security,
    ...(parameters.length ? { parameters } : {}),
    ...(requestBody ? { requestBody } : {}),
    responses,
  };
}
