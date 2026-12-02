import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "商品图 Agent｜从一张照片生成商品场景图",
  description: "上传商品照，选择尺寸、场景和数量，生成可下载的商品图。",
  openGraph: {
    title: "商品图 Agent",
    description: "从一张照片生成多张商品场景图。",
    type: "website",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#eef0f3",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN" data-type="software" data-radius="soft" data-buttons="solid" data-motion="live">
      <body>{children}</body>
    </html>
  );
}
