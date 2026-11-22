// Fail closed until authenticated upload sessions and a malware scanner are available.
Deno.serve(() => Response.json({ error: 'Verification document intake is disabled.' }, { status: 503 }))
