import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { characterImageUrl, parseQwsUrl, termImageUrl } from '../../shared/urls';
import { createTempRoot, removeTempRoot } from '../../test-utils/tempRoot';
import { CharacterRepository } from '../storage/characterRepo';
import { ensureDataRoot } from '../storage/dataRoot';
import { ImageStore } from '../storage/imageStore';
import { resolveQwsFile } from './qwsProtocol';

let root: string;
let characters: CharacterRepository;
let images: ImageStore;

beforeEach(async () => {
  root = await createTempRoot('qws-protocol-');
  await ensureDataRoot(root);
  characters = new CharacterRepository(root);
  images = new ImageStore(root, characters);
});

afterEach(async () => {
  await removeTempRoot(root);
});

describe('qws:// URL 解析', () => {
  it('角色与词条两种形式', () => {
    expect(parseQwsUrl('qws://character/abc/file.png')).toEqual({
      kind: 'character',
      characterId: 'abc',
      fileName: 'file.png',
    });
    expect(parseQwsUrl(`qws://term/${encodeURIComponent('袴 参考.png')}`)).toEqual({
      kind: 'term',
      fileName: '袴 参考.png',
    });
  });

  it('拒绝其它协议、路径穿越与缺段', () => {
    expect(parseQwsUrl('https://example.com/a.png')).toBeNull();
    expect(parseQwsUrl('qws://character/abc/..%2F..%2F设置.json')).toBeNull();
    expect(parseQwsUrl('qws://character/abc/%2E%2E%2F设置.json')).toBeNull();
    expect(parseQwsUrl('qws://character/abc/%2Fetc%2Fpasswd')).toBeNull();
    expect(parseQwsUrl('qws://character/abc')).toBeNull();
    expect(parseQwsUrl('qws://character/abc/a/b.png')).toBeNull();
    expect(parseQwsUrl('qws://other/x.png')).toBeNull();
    expect(parseQwsUrl('qws://term/.hidden.png')).toBeNull();
  });
});

describe('resolveQwsFile', () => {
  it('角色图片与词条图片都能解析到数据根内的真实文件', async () => {
    const bundle = await characters.create({ name: '协议角色' });
    const characterImage = await images.importBytes(
      { kind: 'character', characterId: bundle.meta.id },
      {
        originalName: '立绘.png',
        bytes: new Uint8Array([1, 2, 3]),
        pixelWidth: 10,
        pixelHeight: 10,
      },
    );
    const termImage = await images.importBytes(
      { kind: 'term' },
      {
        originalName: '词条图.png',
        bytes: new Uint8Array([4, 5, 6]),
        pixelWidth: 10,
        pixelHeight: 10,
      },
    );

    const characterFile = await resolveQwsFile(
      root,
      characters,
      characterImageUrl(bundle.meta.id, characterImage.fileName),
    );
    expect(characterFile).toBeTruthy();
    expect(characterFile).toContain(path.join('收藏品'));
    expect(characterFile).toContain(path.join('图片'));

    const termFile = await resolveQwsFile(root, characters, termImageUrl(termImage.fileName));
    expect(termFile).toContain(path.join('词条', '图片', termImage.fileName));
  });

  it('不存在的角色 / 文件 / 越界路径都返回 null', async () => {
    const bundle = await characters.create({ name: '协议角色 2' });
    expect(
      await resolveQwsFile(root, characters, characterImageUrl('no-such-id', 'a.png')),
    ).toBeNull();
    expect(
      await resolveQwsFile(root, characters, characterImageUrl(bundle.meta.id, '不存在.png')),
    ).toBeNull();
    expect(
      await resolveQwsFile(
        root,
        characters,
        `qws://character/${bundle.meta.id}/..%2F..%2F设置.json`,
      ),
    ).toBeNull();
    expect(await resolveQwsFile(root, characters, 'qws://term/..%2F设置.json')).toBeNull();
  });
});
