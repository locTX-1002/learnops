import { Suspense } from "react";
import { LoadBalancerPage } from "@/features/load-balancer/load-balancer-page";

export default function LoadBalancerPracticePage() {
  return (
    <Suspense fallback={<p role="status">...</p>}>
      <LoadBalancerPage />
    </Suspense>
  );
}
