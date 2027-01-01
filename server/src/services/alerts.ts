import type { MonitorRepository } from '../db/repository.js';
import type { AlertDelivery, AlertEventType, Incident, Monitor } from '../types.js';
import type { PulseEventBus } from './events.js';
import { validateHttpUrl } from './urlValidator.js';

export class AlertDispatcher {
  constructor(
    private readonly repo: MonitorRepository,
    private readonly events: PulseEventBus,
    private readonly options: { blockPrivateIps?: boolean; timeoutMs?: number } = {}
  ) {}

  async sendIncidentAlert(
    monitor: Monitor,
    incident: Incident,
    eventType: Exclude<AlertEventType, 'TEST'>
  ): Promise<AlertDelivery | null> {
    if (!monitor.webhookUrl) return null;

    const headline =
      eventType === 'INCIDENT_OPENED'
        ? `[DevPulse ALERT] ${monitor.name} is DOWN (${incident.reason})`
        : `[DevPulse RESOLVED] ${monitor.name} recovered after ${incident.durationMs ?? 0}ms`;

    return this.deliverWebhook(monitor, incident.id, eventType, monitor.webhookUrl, {
      event: eventType,
      text: headline,
      content: headline,
      timestamp: new Date().toISOString(),
      monitor: {
        id: monitor.id,
        name: monitor.name,
        url: monitor.url,
        status: monitor.status,
      },
      incident: {
        id: incident.id,
        status: incident.status,
        reason: incident.reason,
        startedAt: incident.startedAt,
        resolvedAt: incident.resolvedAt,
        durationMs: incident.durationMs,
      },
    });
  }

  async sendTestAlert(monitor: Monitor): Promise<AlertDelivery> {
    if (!monitor.webhookUrl) {
      throw new Error('Monitor does not have a webhookUrl configured');
    }

    const headline = `[DevPulse TEST] Webhook connectivity verified for ${monitor.name}`;
    return this.deliverWebhook(monitor, null, 'TEST', monitor.webhookUrl, {
      event: 'TEST',
      text: headline,
      content: headline,
      timestamp: new Date().toISOString(),
      monitor: {
        id: monitor.id,
        name: monitor.name,
        url: monitor.url,
        status: monitor.status,
      },
    });
  }

  private async deliverWebhook(
    monitor: Monitor,
    incidentId: string | null,
    eventType: AlertEventType,
    webhookUrl: string,
    payload: Record<string, unknown>
  ): Promise<AlertDelivery> {
    const deliveredAt = new Date().toISOString();
    const urlCheck = validateHttpUrl(webhookUrl, {
      blockPrivateIps: this.options.blockPrivateIps,
    });

    if (!urlCheck.valid) {
      const failed = this.repo.recordAlertDelivery({
        incidentId,
        monitorId: monitor.id,
        eventType,
        webhookUrl,
        success: false,
        statusCode: null,
        errorMessage: urlCheck.error ?? 'Invalid webhook URL',
        deliveredAt,
      });
      this.events.emit({ type: 'alert.delivered', payload: { delivery: failed } });
      return failed;
    }

    const controller = new AbortController();
    const timeoutMs = this.options.timeoutMs ?? 5000;
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(webhookUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'user-agent': 'DevPulse-Alert/0.1',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      await response.body?.cancel().catch(() => undefined);

      const success = response.ok;
      const delivery = this.repo.recordAlertDelivery({
        incidentId,
        monitorId: monitor.id,
        eventType,
        webhookUrl,
        success,
        statusCode: response.status,
        errorMessage: success ? null : `Webhook returned HTTP ${response.status}`,
        deliveredAt,
      });
      this.events.emit({ type: 'alert.delivered', payload: { delivery } });
      return delivery;
    } catch (error) {
      const message =
        error instanceof Error
          ? error.name === 'AbortError'
            ? `Webhook timed out after ${timeoutMs}ms`
            : error.message
          : 'Unknown webhook delivery error';

      const delivery = this.repo.recordAlertDelivery({
        incidentId,
        monitorId: monitor.id,
        eventType,
        webhookUrl,
        success: false,
        statusCode: null,
        errorMessage: message,
        deliveredAt,
      });
      this.events.emit({ type: 'alert.delivered', payload: { delivery } });
      return delivery;
    } finally {
      clearTimeout(timer);
    }
  }
}
