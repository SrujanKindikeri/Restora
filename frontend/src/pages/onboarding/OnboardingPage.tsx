import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckCircle2 } from "lucide-react";
import { RestoraLogo } from "@/components/brand/RestoraLogo";
import {
  Alert,
  BodyText,
  Button,
  CardTitle,
  EmailInput,
  GlassSurface,
  PageHeading,
  SupportingText,
  TextInput,
  useToast,
} from "@/components/ui";
import { useAuth } from "@/hooks/useAuth";
import { ApiError } from "@/services/apiClient";
import { organizationApi } from "@/services/organizationApi";

const STEPS = [
  "Organization",
  "Primary Restaurant",
  "First Branch",
  "Owner",
  "Review & Confirm",
];

export const OnboardingPage: React.FC = () => {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const { pushToast } = useToast();

  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const idempotencyKey = useMemo(() => `onb-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, []);

  const [org, setOrg] = useState({
    name: "",
    legal_name: "",
    contact_email: user?.email || "",
    phone: "",
    country: "United States",
    city: "",
    address: "",
    industry: "Food & Beverage",
  });

  const [restaurant, setRestaurant] = useState({
    name: "",
    cuisine_type: "",
    contact_email: "",
  });

  const [branch, setBranch] = useState({
    name: "",
    code: "BR-001",
    city: "",
    timezone: "UTC",
  });

  const handleComplete = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await organizationApi.onboard({
        idempotency_key: idempotencyKey,
        organization: org,
        restaurant,
        branch,
      });
      await refreshUser();
      pushToast({ tone: "success", title: "Organization onboarded successfully" });
      navigate("/organization/dashboard", { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to complete onboarding.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg-secondary)] px-4 py-10">
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="flex justify-center">
          <RestoraLogo variant="primary" showTagline size="lg" />
        </div>

        <GlassSurface variant="primary" className="p-6 sm:p-8 space-y-6">
          <div>
            <PageHeading>Set up your organization</PageHeading>
            <SupportingText className="mt-1">
              Step {step + 1} of {STEPS.length}: {STEPS[step]}
            </SupportingText>
            <div className="mt-3 grid grid-cols-5 gap-1.5">
              {STEPS.map((label, idx) => (
                <div
                  key={label}
                  className={`h-1.5 rounded-full transition-colors ${
                    idx <= step ? "bg-[var(--accent-primary)]" : "bg-[var(--bg-subtle)]"
                  }`}
                />
              ))}
            </div>
          </div>

          {error && <Alert tone="error">{error}</Alert>}

          {step === 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <TextInput
                label="Organization Name"
                value={org.name}
                onChange={(e) => setOrg({ ...org, name: e.target.value })}
                placeholder="Cedar Dining Group"
                required
              />
              <TextInput
                label="Legal Name"
                value={org.legal_name}
                onChange={(e) => setOrg({ ...org, legal_name: e.target.value })}
                placeholder="Cedar Dining LLC"
              />
              <EmailInput
                label="Business Email"
                value={org.contact_email}
                onChange={(e) => setOrg({ ...org, contact_email: e.target.value })}
                required
              />
              <TextInput
                label="Phone"
                value={org.phone}
                onChange={(e) => setOrg({ ...org, phone: e.target.value })}
              />
              <TextInput
                label="Country"
                value={org.country}
                onChange={(e) => setOrg({ ...org, country: e.target.value })}
              />
              <TextInput
                label="City"
                value={org.city}
                onChange={(e) => setOrg({ ...org, city: e.target.value })}
              />
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <TextInput
                label="Primary Restaurant Name"
                value={restaurant.name}
                onChange={(e) => setRestaurant({ ...restaurant, name: e.target.value })}
                placeholder="Cedar Kitchen"
                required
              />
              <TextInput
                label="Cuisine / Category"
                value={restaurant.cuisine_type}
                onChange={(e) => setRestaurant({ ...restaurant, cuisine_type: e.target.value })}
                placeholder="Mediterranean"
              />
              <EmailInput
                label="Restaurant Contact Email"
                value={restaurant.contact_email}
                onChange={(e) => setRestaurant({ ...restaurant, contact_email: e.target.value })}
              />
            </div>
          )}

          {step === 2 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <TextInput
                label="First Branch Name"
                value={branch.name}
                onChange={(e) => setBranch({ ...branch, name: e.target.value })}
                placeholder="Downtown Flagship"
                required
              />
              <TextInput
                label="Branch Code"
                value={branch.code}
                onChange={(e) => setBranch({ ...branch, code: e.target.value })}
              />
              <TextInput
                label="City"
                value={branch.city}
                onChange={(e) => setBranch({ ...branch, city: e.target.value })}
              />
              <TextInput
                label="Timezone"
                value={branch.timezone}
                onChange={(e) => setBranch({ ...branch, timezone: e.target.value })}
              />
            </div>
          )}

          {step === 3 && (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-4 space-y-2">
              <CardTitle>Organization Owner</CardTitle>
              <BodyText>
                {user?.full_name} ({user?.email}) will be assigned as the Organization Owner with
                organization-level administrative permissions.
              </BodyText>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-4 text-sm">
              <div className="flex items-center gap-2 text-[var(--success)] font-medium">
                <CheckCircle2 className="h-4 w-4" />
                Ready to provision your isolated workspace
              </div>
              <p>
                <strong>Organization:</strong> {org.name} ({org.contact_email})
              </p>
              <p>
                <strong>Restaurant:</strong> {restaurant.name} ({restaurant.cuisine_type || "General"})
              </p>
              <p>
                <strong>First Branch:</strong> {branch.name} ({branch.code})
              </p>
            </div>
          )}

          <div className="flex justify-between pt-2">
            <Button
              variant="secondary"
              disabled={step === 0}
              onClick={() => setStep((s) => Math.max(0, s - 1))}
            >
              Back
            </Button>
            {step < STEPS.length - 1 ? (
              <Button onClick={() => setStep((s) => s + 1)}>Continue</Button>
            ) : (
              <Button loading={submitting} onClick={handleComplete}>
                Complete Onboarding
              </Button>
            )}
          </div>
        </GlassSurface>
      </div>
    </div>
  );
};
