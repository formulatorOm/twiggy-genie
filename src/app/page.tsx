export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center px-6 py-16">
      <span className="mb-3 inline-block w-fit rounded-full bg-orange-100 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-orange-700">
        Phase 1 Complete — Foundation Ready
      </span>
      <h1 className="text-4xl font-bold tracking-tight text-stone-900">
        Twiggy Genie
      </h1>
      <p className="mt-4 text-lg text-stone-600">
        Commerce API, authenticated MCP server (<code>/mcp</code>), and Genie AI
        ordering assistant — built with Next.js, TypeScript, Drizzle, and
        Postgres.
      </p>
      <div className="mt-8 grid gap-3 rounded-xl border border-stone-200 bg-white p-6 text-sm text-stone-700 shadow-sm">
        <p className="font-semibold text-stone-900">Active Phase 1 Endpoints:</p>
        <ul className="list-disc space-y-1 pl-5 font-mono text-xs">
          <li>POST /api/auth/signup</li>
          <li>POST /api/auth/login</li>
          <li>POST /api/auth/logout</li>
          <li>GET /api/auth/me</li>
          <li>PUT /api/profile</li>
          <li>POST /api/eval/token</li>
        </ul>
      </div>
    </main>
  );
}
