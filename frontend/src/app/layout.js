import "./globals.css";

export const metadata = {
  title: "Enterprise Solar Monitoring Platform",
  icons: {
    icon: "/company.png",
  },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head>
        <link rel="icon" href="/company.png" type="image/png" />
        {/* OrgChart CSS from public folder */}
        <link
          rel="stylesheet"
          href="/orgchart/dist/css/jquery.orgchart.css"
        />
      </head>
      <body
        className={`antialiased`}
      >
        {children}
      </body>
    </html>
  );
}
