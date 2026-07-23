import sharp from "sharp";

export async function GET() {
  const image = await sharp({
    create: {
      background: { alpha: 1, b: 0, g: 0, r: 0 },
      channels: 4,
      height: 1,
      width: 1,
    },
  })
    .png()
    .toBuffer();

  return Response.json({ imageBytes: image.length, status: "ok" });
}
