# Known issues and decisions

- `src/routes/health.js`: `GET /health` is public on purpose. The load balancer probes it without credentials and it returns no data.
- `src/lib/audit.js`: audit log writes are best-effort. A failed audit write is logged and never fails the request, because the audit store is a separate disk that fills up first.
- Transfers are limited to one currency per organisation. Cross-currency transfers are refused with 422 until FX settlement exists.
