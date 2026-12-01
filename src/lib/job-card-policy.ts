import { detectServiceKind } from "./service-kinds";

export function jobCardPolicy(title: string | null | undefined, insuranceLinked: boolean) {
  const trackingOnly = insuranceLinked || detectServiceKind(title) === "collision";
  return {
    inspection: !trackingOnly,
    workPerformed: !trackingOnly,
    damageReport: false,
    tuning: !trackingOnly,
  };
}