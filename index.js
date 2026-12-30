import { createEngine, EngineError, PLUGIN_ID, PLUGIN_ROOT } from './lib/engine.mjs';
import { loadSkills, PLUGIN_PACKAGE } from './lib/catalog.mjs';
import { createDomainTools } from './lib/tools.mjs';

export const name = PLUGIN_ID;
export const inject = ['skills', 'tools', 'connection'];

export function apply(ctx) {
  const root = PLUGIN_ROOT;

  // Merged from the former standalone skill hub: register the four bundled Skills and the four model-facing tools.
  const skills = loadSkills(root);
  for (const skill of skills) {
    ctx.effect(() => ctx.skills.register({
      name: skill.name,
      description: skill.description,
      source: 'bundled',
      invocation: { modelInvocable: true, userInvocable: true },
      metadata: {
        plugin: PLUGIN_PACKAGE,
        scope: 'platform',
        display_name: skill.title,
        domain: skill.domain,
        environment: skill.environment,
      },
      path: skill.skillFile,
      resourceBase: { kind: 'directory', path: skill.skillDir },
      content: skill.content,
    }), 'jusgo-ocean-tms: skill ' + skill.name);
  }

  for (const tool of createDomainTools({ root })) {
    ctx.effect(() => ctx.tools.register(tool), 'jusgo-ocean-tms: tool ' + tool.name);
  }

  const engine = createEngine({ root });
  const handlers = {
    status: () => engine.status(),
    dashboard: () => engine.dashboard(),
    plans: (params) => engine.plans(params),
    plan_detail: (params) => engine.planDetail(params),
    demands: (params) => engine.demands(params),
    bookings: (params) => engine.bookings(params),
    booking_detail: (params) => engine.bookingDetail(params),
    tracking_list: (params) => engine.trackingList(params),
    tracking_order: (params) => engine.trackingOrder(params),
    exceptions: () => engine.exceptions(),
    exception_detail: (params) => engine.exceptionDetail(params),
    schedule_search: (params) => engine.scheduleSearch(params),
    schedule_detail: (params) => engine.scheduleDetail(params),
    sky_subscriptions: (params) => engine.skySubscriptions(params),
    sky_subscription_detail: (params) => engine.skySubscriptionDetail(params),
  };

  if (ctx.connection?.fetch?.register) {
    ctx.effect(() => ctx.connection.fetch.register({
      path: '/api/jusgo.ocean-tms',
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch(req) {
        if (req.method !== 'POST' || req.headers.get('x-jusgo-ocean-tms') !== '1') {
          return new Response(null, { status: 403 });
        }
        let payload = {};
        try {
          payload = await req.json();
        } catch {
          payload = {};
        }
        const action = typeof payload?.action === 'string' ? payload.action : '';
        const handler = handlers[action];
        if (!handler) return Response.json({ ok: false, error: '未知操作。' }, { status: 400, headers: { 'cache-control': 'no-store' } });
        try {
          const params = payload && typeof payload.params === 'object' && payload.params !== null ? payload.params : {};
          const data = await handler(params);
          return Response.json({ ok: true, data }, { headers: { 'cache-control': 'no-store' } });
        } catch (error) {
          if (error instanceof EngineError) {
            return Response.json({ ok: false, error: error.message, code: error.code }, { status: 400, headers: { 'cache-control': 'no-store' } });
          }
          return Response.json({ ok: false, error: '数据查询失败：' + String(error?.message || error) }, { status: 500, headers: { 'cache-control': 'no-store' } });
        }
      },
    }), 'jusgo-ocean-tms: data route');
  }
}
