import { describe, expect, it } from "vitest";
import { isDmarcReport } from "../../supabase/functions/_shared/dmarc-report";

describe("isDmarcReport", () => {
  it("reconoce los informes de Google, Microsoft, Zoho y GoDaddy", () => {
    expect(isDmarcReport("noreply-dmarc-support@google.com", "Report domain: acme.com Submitter: google.com Report-ID: 1234567890")).toBe(true);
    expect(isDmarcReport("dmarcreport@microsoft.com", "Report Domain: acme.com Submitter: protection.outlook.com Report-ID: <a1b2@x>")).toBe(true);
    expect(isDmarcReport("dmarcreport@microsoft.com", "[Preview] Report Domain: acme.store Submitter: enterprise.protection.outlook.com Report-ID: <x>")).toBe(true);
    expect(isDmarcReport("noreply-dmarc@zoho.com", "Report Domain: acme.es Submitter: zoho.com Report-ID: 99")).toBe(true);
    expect(isDmarcReport("dmarcreports@secureserver.net", "DMARC Aggregate Report for acme.com")).toBe(true);
    // metlife.com manda sus informes desde mailer-daemon@
    expect(isDmarcReport("mailer-daemon@metlife.com", "Report Domain: acme.store Submitter: metlife.com Report-ID: <8fc37d$6>")).toBe(true);
  });

  it("no toca a personas, respuestas ni rebotes", () => {
    expect(isDmarcReport("alfredo@dmarcadvisor.com", "Re: Lucy - Dmarc Advisor")).toBe(false);
    expect(isDmarcReport("mailer-daemon@metlife.com", "Undeliverable: DMARC report for acme.com")).toBe(false);
    expect(isDmarcReport("postmaster@acme.com", "Delivery Status Notification (Failure)")).toBe(false);
    expect(isDmarcReport("ana@google.com", "Re: propuesta para Google")).toBe(false);
    expect(isDmarcReport("letty.polo@microsoft.com", "Report de la reunión de ayer")).toBe(false);
    expect(isDmarcReport("dmarc@acme.com", "Fwd: Report Domain: acme.com Submitter: google.com")).toBe(false);
    expect(isDmarcReport("", "")).toBe(false);
  });
});
