/** 存储服务组合根：主进程 IPC 与种子脚本共用同一套仓库。 */

import { CharacterRepository } from './characterRepo';
import { ImageStore } from './imageStore';
import { KindRepository } from './kindsRepo';
import { SettingsRepository } from './settingsRepo';
import { TemplateRepository } from './templateRepo';
import { TermRepository } from './termRepo';

export class QwsService {
  readonly kinds: KindRepository;
  readonly characters: CharacterRepository;
  readonly terms: TermRepository;
  readonly templates: TemplateRepository;
  readonly settings: SettingsRepository;
  readonly images: ImageStore;
  /** 由 ensureDataRoot 的结果设置；false 时所有写操作会被拒绝（R2）。 */
  writable = true;

  constructor(readonly root: string) {
    this.kinds = new KindRepository(root);
    this.characters = new CharacterRepository(root, this.kinds);
    this.terms = new TermRepository(
      root,
      () => this.characters.scanAll(),
      () => this.kinds.getAll(),
    );
    this.templates = new TemplateRepository(root, this.kinds);
    this.settings = new SettingsRepository(root);
    this.images = new ImageStore(root, this.characters);
  }
}
