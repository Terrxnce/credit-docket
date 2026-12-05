import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title:"Credit Docket | Reseller reconciliation",
  description:"Verify that cloud service credits reached the right customer.",
};

export default function Layout({children}:{children:React.ReactNode}) {
  return <html lang="en"><body>{children}</body></html>;
}
