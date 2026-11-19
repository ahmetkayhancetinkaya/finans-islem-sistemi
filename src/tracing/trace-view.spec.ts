import { SpanStatusCode } from '@opentelemetry/api';
import { ReadableSpan } from '@opentelemetry/sdk-trace-base';
import { CodeIndex } from './code-index';
import { buildTraceView, findCall } from './trace-view';
import { LAYER_ATTRIBUTE } from './tracer';

const TRACE = 'a'.repeat(32);

/** Test için asgari ReadableSpan (ms cinsinden başlangıç ve süre) */
function span(
  id: string,
  parent: string | null,
  name: string,
  startMs: number,
  durationMs: number,
  attributes: Record<string, unknown> = {},
  error?: string,
): ReadableSpan {
  const hr = (ms: number): [number, number] => [Math.floor(ms / 1000), (ms % 1000) * 1e6];
  return {
    name,
    attributes,
    startTime: hr(1_000_000 + startMs),
    duration: hr(durationMs),
    status: error ? { code: SpanStatusCode.ERROR, message: error } : { code: SpanStatusCode.OK },
    spanContext: () => ({ traceId: TRACE, spanId: id, traceFlags: 1 }),
    parentSpanContext: parent ? { traceId: TRACE, spanId: parent, traceFlags: 1 } : undefined,
  } as unknown as ReadableSpan;
}

describe('buildTraceView', () => {
  const spans = [
    span('db', 'eng', 'prisma:engine:db_query', 6, 2, {
      'db.query.text': 'SELECT "public"."customers"."id" FROM "public"."customers"',
    }),
    // Prisma'nın ara span'i: panelde gösterilmez, db_query en yakın görünen atası 'op'a bağlanır
    span('eng', 'op', 'prisma:engine:query', 5.5, 3),
    span('op', 'svc', 'prisma:client:operation', 5, 4, { model: 'Customer', method: 'findMany' }),
    span('svc', 'ctl', 'CustomersService.findAll', 4, 6, { [LAYER_ATTRIBUTE]: 'service' }),
    span('ctl', 'root', 'CustomersController.findAll', 3, 8, { [LAYER_ATTRIBUTE]: 'controller' }),
    span('guard', 'root', 'AuthGuard', 1, 1, {
      [LAYER_ATTRIBUTE]: 'guard',
      'session.cookie': 'gizli',
    }),
    span('root', null, 'HTTP GET /api/v1/customers', 0, 12, {
      [LAYER_ATTRIBUTE]: 'http',
      'http.request.method': 'GET',
      'url.path': '/api/v1/customers',
      'http.response.status_code': 200,
    }),
  ];

  it('kök span olmadan null döner', () => {
    expect(buildTraceView(spans.filter((s) => s.name !== 'HTTP GET /api/v1/customers'))).toBeNull();
  });

  it('adımları ağaç sırasına ve derinliğe göre dizer', () => {
    const view = buildTraceView(spans)!;
    expect(view).toMatchObject({
      method: 'GET',
      path: '/api/v1/customers',
      status: 200,
      durationMs: 12,
    });
    expect(view.steps.map((s) => [s.depth, s.name])).toEqual([
      [0, 'HTTP GET /api/v1/customers'],
      [1, 'AuthGuard'],
      [1, 'CustomersController.findAll'],
      [2, 'CustomersService.findAll'],
      [3, 'Prisma Customer.findMany'],
      [4, 'SQL SELECT'],
    ]);
  });

  it("Prisma span'lerini katmanlara ayırır, SQL'den tablo/kolon çıkarır", () => {
    const view = buildTraceView(spans)!;
    const sql = view.steps.find((s) => s.layer === 'db')!;
    expect(sql.parentId).toBe('op');
    expect(sql.tables).toEqual([{ table: 'customers', columns: ['id'] }]);
    expect(view.steps.find((s) => s.layer === 'orm')!.name).toBe('Prisma Customer.findMany');
  });

  it("başlangıçları kök span'e göre ms olarak verir", () => {
    const view = buildTraceView(spans)!;
    expect(view.steps.find((s) => s.name === 'AuthGuard')!.startMs).toBe(1);
  });

  it('hassas öznitelikleri göndermez, hataları işaretler', () => {
    const view = buildTraceView([
      ...spans,
      span(
        'err',
        'root',
        'ValidationPipe X',
        2,
        1,
        { [LAYER_ATTRIBUTE]: 'validation' },
        'VALIDATION_ERROR',
      ),
    ])!;
    expect(view.steps.find((s) => s.name === 'AuthGuard')!.attributes).not.toHaveProperty(
      'session.cookie',
    );
    expect(view.steps.find((s) => s.id === 'err')).toMatchObject({
      status: 'error',
      error: 'VALIDATION_ERROR',
    });
  });
});

describe('kaynak kod eşleştirme', () => {
  const index: CodeIndex = {
    'CustomersService.findAll': {
      file: 'src/customers/customers.service.ts',
      startLine: 40,
      code: [
        'async findAll(query: ListCustomersQueryDto) {',
        '  const where = buildWhere(query);',
        '  const [rows, total] = await this.prisma.$transaction([',
        '    this.prisma.customer.findMany({',
        '      where,',
        "      orderBy: { createdAt: 'desc' },",
        '    }),',
        '    this.prisma.customer.count({ where }),',
        '  ]);',
        '}',
      ].join('\n'),
    },
    'CustomersController.findAll': {
      file: 'src/customers/customers.controller.ts',
      startLine: 10,
      code: 'findAll() {}',
    },
    traceMiddleware: {
      file: 'src/tracing/trace.middleware.ts',
      startLine: 13,
      code: 'function traceMiddleware() {}',
    },
  };

  it('controller, servis ve HTTP adımlarına kendi kodunu ekler', () => {
    const view = buildTraceView(spans(), index)!;
    expect(view.steps.find((s) => s.name === 'CustomersService.findAll')!.code!.startLine).toBe(40);
    expect(view.steps.find((s) => s.layer === 'http')!.code!.file).toBe(
      'src/tracing/trace.middleware.ts',
    );
  });

  it('Prisma adımına servis metodundaki çağrının tamamını ekler', () => {
    const orm = buildTraceView(spans(), index)!.steps.find((s) => s.layer === 'orm')!;
    expect(orm.code).toEqual({
      file: 'src/customers/customers.service.ts',
      startLine: 43,
      code: "this.prisma.customer.findMany({\n  where,\n  orderBy: { createdAt: 'desc' },\n}),",
    });
  });

  it('aynı çağrı iki dalda varsa: çalışma sayısı eşitse sırayla, değilse iki dalı birlikte gösterir', () => {
    const code = {
      file: 'src/x.ts',
      startLine: 1,
      code: [
        'async move() {',
        '  if (source) {',
        '    await tx.account.update({ where: { id: source.id } });',
        '  }',
        '  if (target) {',
        '    await tx.account.update({ where: { id: target.id } });',
        '  }',
        '}',
      ].join('\n'),
    };
    // Transfer: iki çalışma, iki çağrı yeri
    expect(findCall(code, 'Account', 'update', { index: 1, total: 2 })!.startLine).toBe(6);
    // Para yatırma: tek çalışma ama iki olası yer -> iki dal koşullarıyla birlikte
    const both = findCall(code, 'Account', 'update', { index: 0, total: 1 })!;
    expect(both.startLine).toBe(2);
    expect(both.code.split('\n')).toHaveLength(5);
    expect(both.code).toContain('if (target) {');
  });

  it('çağrı bulunamazsa kod eklemez', () => {
    expect(findCall(index['CustomersService.findAll'], 'Account', 'update')).toBeNull();
  });

  function spans() {
    const hr = (ms: number): [number, number] => [1000, ms * 1e6];
    const s = (
      id: string,
      parent: string | null,
      name: string,
      attributes: Record<string, unknown>,
    ) =>
      ({
        name,
        attributes,
        startTime: hr(Number(id.length)),
        duration: hr(1),
        status: { code: SpanStatusCode.OK },
        spanContext: () => ({ traceId: TRACE, spanId: id, traceFlags: 1 }),
        parentSpanContext: parent ? { traceId: TRACE, spanId: parent, traceFlags: 1 } : undefined,
      }) as unknown as ReadableSpan;
    return [
      s('r', null, 'HTTP GET /api/v1/customers', { [LAYER_ATTRIBUTE]: 'http' }),
      s('ct', 'r', 'CustomersController.findAll', { [LAYER_ATTRIBUTE]: 'controller' }),
      s('svc', 'ct', 'CustomersService.findAll', { [LAYER_ATTRIBUTE]: 'service' }),
      s('oper', 'svc', 'prisma:client:operation', { model: 'Customer', method: 'findMany' }),
    ];
  }
});
