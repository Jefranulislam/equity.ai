import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrg } from "@/contexts/org-context";
import { EMPTY_BRANDING, type OrgBranding } from "@/lib/brand";

export const orgBrandingKey = (orgId: string | undefined) => ["org-branding", orgId] as const;

/**
 * The current workspace's logo / colour / invoice footer.
 * Fails soft: if the branding migration has not been applied yet the query
 * errors and we fall back to empty branding instead of breaking the app.
 */
export function useOrgBranding(): OrgBranding {
  const { currentOrg } = useOrg();
  const { data } = useQuery({
    queryKey: orgBrandingKey(currentOrg?.id),
    enabled: Boolean(currentOrg),
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async (): Promise<OrgBranding> => {
      const { data, error } = await supabase
        .from("organizations")
        .select("logo_url,brand_color,invoice_footer")
        .eq("id", currentOrg!.id)
        .single();
      if (error || !data) return EMPTY_BRANDING;
      return data;
    },
  });
  return data ?? EMPTY_BRANDING;
}
