import { BigQuery } from "@google-cloud/bigquery";
import { getVercelOidcToken } from "@vercel/functions/oidc";
import { ExternalAccountClient } from "google-auth-library";

export const PROJECT = process.env.BQ_PROJECT || "equity-alpha";
export const DATASET = process.env.BQ_DATASET || "Source_Tables";
export const TABLE = process.env.BQ_TABLE || "Universal_NOCOLLT";
export const TABLE_REF = `\`${PROJECT}.${DATASET}.${TABLE}\``;

const IDENT = /^[A-Za-z0-9_-]+$/;
export const validTable = () => [PROJECT, DATASET, TABLE].every((s) => IDENT.test(s));

let client: BigQuery | null = null;

// Keyless sign-in: Vercel issues a short-lived OIDC token for this deployment, Google's
// Workload Identity Federation swaps it for access as the read-only service account.
// (The organization blocks service account keys, so no key is stored anywhere.)
export function bigquery(): BigQuery {
  if (client) return client;
  const projectNumber = process.env.GCP_PROJECT_NUMBER;
  const pool = process.env.GCP_WORKLOAD_IDENTITY_POOL_ID;
  const provider = process.env.GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID;
  const serviceAccount = process.env.GCP_SERVICE_ACCOUNT_EMAIL;
  if (!projectNumber || !pool || !provider || !serviceAccount) {
    throw new Error(
      "Missing GCP_PROJECT_NUMBER, GCP_WORKLOAD_IDENTITY_POOL_ID, GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID or GCP_SERVICE_ACCOUNT_EMAIL",
    );
  }
  const authClient = ExternalAccountClient.fromJSON({
    type: "external_account",
    audience: `//iam.googleapis.com/projects/${projectNumber}/locations/global/workloadIdentityPools/${pool}/providers/${provider}`,
    subject_token_type: "urn:ietf:params:oauth:token-type:jwt",
    token_url: "https://sts.googleapis.com/v1/token",
    service_account_impersonation_url: `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${serviceAccount}:generateAccessToken`,
    subject_token_supplier: { getSubjectToken: getVercelOidcToken },
  });
  if (!authClient) throw new Error("Could not build Google credentials from the Vercel OIDC token");
  client = new BigQuery({ projectId: PROJECT, authClient });
  return client;
}
