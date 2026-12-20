# .plumb.md profile template

Put a `.plumb.md` at the repo root to tell plumb what the code cannot. One `key: value` per line; plumb reads these keys and lists any others as notes in the report.

```
scale: single service, about 200 requests a minute at peak
tenancy: multi (organisations; org_id on every row)
gateway: Cloudflare in front; rate limits on /api/login and /api/reset are set there
guide: Zalando RESTful API Guidelines
consumers: our web app and two partner integrations that pin v1
```

- `scale`: plumb suppresses checks tagged `scale` (retry budgets, circuit breakers, load shedding, stampede protection) unless this names several services, high traffic or a cluster.
- `tenancy`: `single` or `multi`. Tenancy checks still run, but a single-tenant answer is recorded as an assumption.
- `gateway`: controls enforced outside the repo. An `Absent` finding for a control named here should be dropped or downgraded with this line cited.
- `guide`: a declared style guide wins over cross-vendor consensus in the precedence order.
- `consumers`: who breaks when the contract changes; drives `contract.no-breaking-change`.
