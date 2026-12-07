import { randomUUID } from "node:crypto";
import type postgres from "postgres";
import { eventSchemas, topicFor, type DomainEvent, type EventData, type EventType } from "@academy/contracts";
import type { Tx } from "../db/client.js";

export const EVENT_SOURCE = "academy/api";

/**
 * Records a domain event in the outbox inside the caller's transaction, so the
 * event is published if and only if the domain change commits.
 */
export async function appendEvent<T extends EventType>(
  tx: Tx,
  tenantId: string,
  type: T,
  data: EventData<T>,
  subject?: string,
): Promise<DomainEvent<T>> {
  eventSchemas[type].parse(data);
  const event: DomainEvent<T> = {
    specversion: "1.0",
    id: randomUUID(),
    type,
    source: EVENT_SOURCE,
    ...(subject ? { subject } : {}),
    time: new Date().toISOString(),
    datacontenttype: "application/json",
    tenantid: tenantId,
    data,
  };
  await tx`
    insert into outbox (id, tenant_id, type, topic, payload)
    values (${event.id}, ${tenantId}, ${type}, ${topicFor(type)}, ${tx.json(event as unknown as postgres.JSONValue)})
  `;
  return event;
}
