export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export interface OrderTimelineStep {
  status: OrderStatus;
  label: string;
  estimatedAt: string;
  completed: boolean;
  active: boolean;
}

export const ORDER_LIFECYCLE: ReadonlyArray<Exclude<OrderStatus, "CANCELLED">> =
  ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];

/**
 * Serverless-safe deterministic progression thresholds (seconds since placedAt).
 * Works across restarts and multiple instances without relying on setTimeout.
 */
const STAGE_THRESHOLDS_SECONDS: ReadonlyArray<{
  status: Exclude<OrderStatus, "CANCELLED">;
  afterSeconds: number;
  label: string;
}> = [
  { status: "PLACED", afterSeconds: 0, label: "Order placed" },
  { status: "ACCEPTED", afterSeconds: 15, label: "Restaurant accepted order" },
  {
    status: "PREPARING",
    afterSeconds: 35,
    label: "Kitchen is preparing your food",
  },
  {
    status: "OUT_FOR_DELIVERY",
    afterSeconds: 65,
    label: "Rider picked up your order",
  },
  { status: "DELIVERED", afterSeconds: 100, label: "Delivered" },
];

export function computeSimulatedStatus(
  placedAt: Date,
  currentStoredStatus: OrderStatus,
  now = new Date()
): OrderStatus {
  if (currentStoredStatus === "CANCELLED") return "CANCELLED";

  const elapsedSeconds = Math.max(
    0,
    Math.floor((now.getTime() - placedAt.getTime()) / 1000)
  );

  let derived: OrderStatus = "PLACED";
  for (const stage of STAGE_THRESHOLDS_SECONDS) {
    if (elapsedSeconds >= stage.afterSeconds) {
      derived = stage.status;
    }
  }
  return derived;
}

export function canCancelOrder(status: OrderStatus): boolean {
  return (
    status === "PLACED" || status === "ACCEPTED" || status === "PREPARING"
  );
}

export function buildOrderTimeline(
  placedAt: Date,
  currentStatus: OrderStatus,
  cancelledAt?: Date | null
): OrderTimelineStep[] {
  const currentIdx =
    currentStatus === "CANCELLED"
      ? -1
      : ORDER_LIFECYCLE.indexOf(currentStatus);

  const steps: OrderTimelineStep[] = STAGE_THRESHOLDS_SECONDS.map(
    (stage, idx) => ({
      status: stage.status,
      label: stage.label,
      estimatedAt: new Date(
        placedAt.getTime() + stage.afterSeconds * 1000
      ).toISOString(),
      completed: currentStatus !== "CANCELLED" && idx <= currentIdx,
      active: currentStatus === stage.status,
    })
  );

  if (currentStatus === "CANCELLED") {
    steps.push({
      status: "CANCELLED",
      label: "Order cancelled",
      estimatedAt: (cancelledAt ?? new Date()).toISOString(),
      completed: true,
      active: true,
    });
  }

  return steps;
}
