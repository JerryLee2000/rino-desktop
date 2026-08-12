"""Generate Rino's Windows app icons from the transparent renderer logo."""

from pathlib import Path

from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parents[1]
LOGO_PATH = ROOT / "src" / "renderer" / "assets" / "rino-logo.png"
ICON_DIR = ROOT / "src-tauri" / "icons"
MASTER_SIZE = 1024
CARD_MARGIN = 56
CARD_RADIUS = 196
LOGO_SIZE = 720


def rounded_mask(size: int, margin: int, radius: int) -> Image.Image:
    scale = 4
    mask = Image.new("L", (size * scale, size * scale), 0)
    draw = ImageDraw.Draw(mask)
    draw.rounded_rectangle(
        (
            margin * scale,
            margin * scale,
            (size - margin - 1) * scale,
            (size - margin - 1) * scale,
        ),
        radius=radius * scale,
        fill=255,
    )
    return mask.resize((size, size), Image.Resampling.LANCZOS)


def build_master() -> Image.Image:
    logo = Image.open(LOGO_PATH).convert("RGBA")
    alpha_box = logo.getchannel("A").getbbox()
    if alpha_box is None:
        raise RuntimeError(f"No visible logo pixels found in {LOGO_PATH}")

    logo = logo.crop(alpha_box)
    logo.thumbnail((LOGO_SIZE, LOGO_SIZE), Image.Resampling.LANCZOS)

    card = Image.new("RGBA", (MASTER_SIZE, MASTER_SIZE), (255, 255, 255, 0))
    card.putalpha(rounded_mask(MASTER_SIZE, CARD_MARGIN, CARD_RADIUS))

    x = (MASTER_SIZE - logo.width) // 2
    y = (MASTER_SIZE - logo.height) // 2
    card.alpha_composite(logo, (x, y))
    return card


def main() -> None:
    ICON_DIR.mkdir(parents=True, exist_ok=True)
    master = build_master()

    master.save(ICON_DIR / "rino-app-icon.png", optimize=True)
    master.resize((32, 32), Image.Resampling.LANCZOS).save(
        ICON_DIR / "32x32.png", optimize=True
    )
    master.resize((128, 128), Image.Resampling.LANCZOS).save(
        ICON_DIR / "128x128.png", optimize=True
    )
    master.resize((256, 256), Image.Resampling.LANCZOS).save(
        ICON_DIR / "128x128@2x.png", optimize=True
    )
    master.save(
        ICON_DIR / "icon.ico",
        format="ICO",
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )

    print(f"Generated rounded Rino icons in {ICON_DIR}")


if __name__ == "__main__":
    main()
