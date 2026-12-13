// A self-contained example made of vector shapes and sample text.
export async function makeSample() {
  const photo = document.createElement('canvas')
  photo.width = 1400
  photo.height = 1650
  const ctx = photo.getContext('2d')!
  ctx.fillStyle = '#59645e'
  ctx.fillRect(0, 0, photo.width, photo.height)
  for (let y = 12; y < photo.height; y += 24) {
    ctx.fillStyle = y % 48 === 12 ? '#5c6861' : '#535f58'
    ctx.fillRect(0, y, photo.width, 2)
  }
  ctx.setTransform(1, -0.095, 0.13, 1, 120, 202)
  ctx.shadowColor = '#1c2521a0'
  ctx.shadowBlur = 35
  ctx.shadowOffsetY = 20
  const shade = ctx.createLinearGradient(0, 0, 1100, 860)
  shade.addColorStop(0, '#d4cfb6')
  shade.addColorStop(0.5, '#efe9d8')
  shade.addColorStop(1, '#b9b3a0')
  ctx.fillStyle = shade
  ctx.fillRect(0, 0, 970, 1300)
  ctx.shadowColor = 'transparent'
  const ink = (size: number, content: string, x: number, y: number, color = '#333c37', weight = 400) => {
    ctx.fillStyle = color
    ctx.font = `${weight} ${size}px Arial`
    ctx.fillText(content, x, y)
  }
  ink(21, 'FIELD NOTES     /     08.21', 80, 110, '#405d50', 700)
  ink(68, 'Studio inventory', 80, 227, '#243b30', 700)
  ink(26, 'Workroom supply audit', 84, 282, '#56594d')
  ctx.fillStyle = '#6e8073'
  ctx.fillRect(80, 327, 810, 3)
  const items = ['Archival folders', 'Cotton drawing paper', 'Fineliner pens', 'Drafting tape', 'Index cards', 'Graphite pencils', 'Acrylic rulers', 'Binding clips']
  ink(21, 'ITEM', 84, 407, '#405d50', 700)
  ink(21, 'QUANTITY', 615, 407, '#405d50', 700)
  for (const [i, item] of items.entries()) {
    const y = 475 + i * 62
    ink(27, item, 84, y)
    ink(27, String([12, 48, 6, 3, 25, 16, 4, 30][i]), 660, y)
    ctx.fillStyle = '#a6a697'
    ctx.fillRect(80, y + 20, 810, 2)
  }
  ink(21, 'CHECKED BY', 84, 1090, '#405d50', 700)
  ink(30, 'J. Morgan', 84, 1144, '#314e79')
  ctx.save()
  ctx.translate(728, 1100)
  ctx.rotate(-0.18)
  ctx.strokeStyle = '#975141'
  ctx.lineWidth = 5
  ctx.strokeRect(-94, -38, 190, 76)
  ink(28, 'REVIEWED', -77, 10, '#975141', 700)
  ctx.restore()
  const blob = await new Promise<Blob>((resolve, reject) => photo.toBlob(result => {
    if (result) resolve(result)
    else reject(new Error('Could not create the sample document.'))
  }, 'image/jpeg', 0.94))
  return new File([blob], 'Studio inventory.jpg', { type: 'image/jpeg' })
}
