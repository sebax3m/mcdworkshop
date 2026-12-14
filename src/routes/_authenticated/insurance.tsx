import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { canAccessInsurance } from "@/lib/insurance-access";

export const Route = createFileRoute("/_authenticated/insurance")({
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !canAccessInsurance(data.user?.id)) {
      throw redirect({ to: "/calendar", replace: true });
    }
  },
  component: () => <Outlet />,
});
