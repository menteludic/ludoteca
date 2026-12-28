/**
 * Where the images of the catalogue live. It lives at the edge: it reads and
 * writes the disk.
 *
 * The name is decided by the caller (`ImageSource.fileNameOf`), and this module
 * is the last gate before the file system: anything that could walk out of its
 * directory is refused here, whatever the caller believed. The file is written
 * under a half name and renamed, so a run that dies half way leaves nothing that
 * looks like a good image.
 */

/** A name this module accepts: a plain name, one dot, a plain extension. */
const SAFE_NAME = /^[A-Za-z0-9_-]+\.[A-Za-z0-9]+$/;

/** What is appended while a file is being written. */
const HALF = '.part';

/**
 * @typedef {object} ImageStoreConfig
 * @property {{mkdirSync: Function, writeFileSync: Function, renameSync: Function,
 *   existsSync: Function}} fs File system.
 * @property {(...parts: string[]) => string} join Builds a path.
 * @property {string} dir Directory the images live in.
 */

/**
 * Builds the store of images.
 *
 * @param {ImageStoreConfig} config Dependencies, all of them injected.
 * @returns {ImageStoreShape} Frozen module.
 */
const ImageStore = (config) => {
  if (config === undefined || config.fs === undefined || config.join === undefined) {
    throw new Error('ImageStore needs the file system and a way to join paths');
  }

  if (typeof config.dir !== 'string' || config.dir === '') {
    throw new Error('ImageStore needs a directory to write in');
  }

  const {fs, join, dir} = config;

  /**
   * Builds the path of one image.
   *
   * @param {string} name Name of the file.
   * @returns {string} Absolute path.
   */
  const _pathOf = (name) => join(dir, name);

  /**
   * Tells whether an image is already stored, so a run does not download it twice.
   *
   * @param {string} name Name of the file.
   * @returns {boolean} True when the file is there.
   */
  const has = (name) => fs.existsSync(_pathOf(name));

  /**
   * Writes one image and answers the name it was stored under.
   *
   * @param {string} name Name of the file, without a directory.
   * @param {Uint8Array} bytes Content of the image.
   * @returns {string} The name it was stored under.
   */
  const save = (name, bytes) => {
    if (!SAFE_NAME.test(String(name))) {
      throw new Error(`ImageStore refuses the name ${String(name)}`);
    }

    const half = `${_pathOf(name)}${HALF}`;

    fs.mkdirSync(dir, {recursive: true});
    fs.writeFileSync(half, bytes);
    fs.renameSync(half, _pathOf(name));

    return name;
  };

  return Object.freeze({has, save});
};

/**
 * @typedef {object} ImageStoreShape
 * @property {(name: string) => boolean} has
 * @property {(name: string, bytes: Uint8Array) => string} save
 */

export {ImageStore};
