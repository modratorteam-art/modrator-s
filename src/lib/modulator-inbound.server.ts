/**
 * The transfer package included the route entry point but not the source-side
 * `modulator-inbound.server` adapter. Keep the route explicit and fail closed
 * rather than pretending to accept unverified external orders.
 */
export async function handleModulatorInboundWebhook(_request: Request): Promise<Response> {
  return Response.json(
    {
      error: "integration_not_available",
      message: "Modrator inbound adapter was not included in the transfer package.",
    },
    { status: 501 },
  );
}
